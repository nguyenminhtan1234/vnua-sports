import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { defaultRatesForType } from '../src/services/pricing.service.js';
import { AppError } from '../src/utils/apiResponse.js';

describe('Legacy schedule reads the shared football calendar and delegates slots to bookingService', () => {
  const field = { id: 9, name: 'C1', rates: defaultRatesForType('11v11') };
  const calls = [];
  let server;
  let base;
  let customerToken;
  let ownerToken;

  before(async () => {
    process.env.JWT_SECRET = 'test_legacy_schedule';
    customerToken = jwt.sign({ sub: 12, role: 'CUSTOMER' }, process.env.JWT_SECRET);
    ownerToken = jwt.sign({ sub: 1, role: 'OWNER' }, process.env.JWT_SECRET);

    const fieldService = {
      async listFields() {
        return [field];
      },
      async getScheduleMatrix(date, players) {
        calls.push({ type: 'getScheduleMatrix', date, players });
        const slots = Array.from({ length: 32 }, (_, i) => ({
          state: [0, 1, 5, 0, 2, 2, 3, 0][i] ?? 0,
        }));
        return { date, openHour: 6, closeHour: 22, fields: [{ ...field, slots }] };
      },
    };

    const bookingService = {
      async createBooking(userId, payload) {
        calls.push({ type: 'createBooking', userId, payload });
        if (!payload.contactName || !payload.contactPhone) {
          throw new AppError(400, 'Thiếu thông tin liên hệ');
        }
        return { id: 1, code: 'VNUA-LEGACY', status: payload.paymentMethod === 'QR_TRANSFER' ? 'TEMP_LOCKED' : 'PENDING_CONFIRMATION', ...payload };
      },
      async getBookingByCode(code) {
        calls.push({ type: 'getBookingByCode', code });
        if (code === 'VNUA-CONFIRMED') {
          return { id: 2, code, status: 'CONFIRMED' };
        }
        if (code === 'VNUA-MISSING') {
          throw new AppError(404, 'Không tìm thấy đơn đặt sân');
        }
        return { id: 1, code, status: 'TEMP_LOCKED' };
      },
      async cancelBooking(code, requester, body, idempotencyKey) {
        calls.push({ type: 'cancelBooking', code, requester, body, idempotencyKey });
        return { id: 1, code, status: 'CANCELLED' };
      },
    };

    server = createApp({ fieldService, bookingService }).listen(0, '127.0.0.1');
    await new Promise((resolve) => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api/schedule';
  });

  after(() => server.close());

  it('groups pairs without offering a partially occupied hour and hides PII/order codes', async () => {
    const res = await fetch(base + '?date=2026-12-22');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { data } = await res.json();
    assert.equal(data.timeSlots.length, 16);
    assert.deepEqual(data.summary, { totalSlots: 16, booked: 2, available: 12, locked: 2 });
    assert.deepEqual(
      data.courts[0].slots.slice(0, 5).map((s) => s.status),
      ['BOOKED', 'LOCKED', 'LOCKED', 'BOOKED', 'AVAILABLE']
    );
    for (const slot of data.courts[0].slots) {
      assert.equal(slot.lockExpiresAt, null);
      assert.equal(slot.lockedBy, null);
      assert.equal(slot.bookingId, null);
    }
  });

  it('validates courtId (400), keeps court/players/sportType filters and real dynamic prices', async () => {
    const badCourt = await fetch(base + '?date=2026-12-22&courtId=abc');
    assert.equal(badCourt.status, 400);

    const { data } = await (await fetch(base + '?date=2026-12-22&courtId=9&players=11')).json();
    assert.equal(data.courts[0].slots[3].price, 350000);
    assert.equal(data.courts[0].slots[12].price, 500000);
    assert.equal(data.courts[0].slots[12].isGoldenHour, true);

    for (const filter of ['sportType=BADMINTON', 'courtId=1']) {
      const result = await (await fetch(base + '?' + filter)).json();
      assert.deepEqual(result.data.courts, []);
    }
  });

  it('enforces auth (401) and sensitive payment field blocking (400) on slot actions', async () => {
    for (const action of ['lock', 'book', 'unlock', 'cancel']) {
      const unauth = await fetch(base + '/slots/' + action, { method: 'POST' });
      assert.equal(unauth.status, 401);
    }

    const sensitive = await fetch(base + '/slots/book', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + customerToken,
      },
      body: JSON.stringify({ cardNumber: '4111111111111111' }),
    });
    assert.equal(sensitive.status, 400);
  });

  it('delegates lock and book to bookingService.createBooking with legacy mapping', async () => {
    calls.length = 0;
    const missingContact = await fetch(base + '/slots/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + customerToken },
      body: JSON.stringify({ courtId: 9, date: '2026-12-22', slotId: 'slot-17' }),
    });
    assert.equal(missingContact.status, 400);

    const lockRes = await fetch(base + '/slots/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + customerToken },
      body: JSON.stringify({
        courtId: 9,
        date: '2026-12-22',
        slotId: 'slot-17',
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        paymentMethod: 'AT_FIELD', // lock must force QR_TRANSFER
      }),
    });
    assert.equal(lockRes.status, 201);
    const lockCall = calls.find((c) => c.type === 'createBooking');
    assert.equal(lockCall.userId, 12);
    assert.equal(lockCall.payload.fieldId, 9);
    assert.equal(lockCall.payload.hour, 17);
    assert.equal(lockCall.payload.minutes, 60);
    assert.equal(lockCall.payload.paymentMethod, 'QR_TRANSFER');

    calls.length = 0;
    const bookRes = await fetch(base + '/slots/book', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + customerToken },
      body: JSON.stringify({
        fieldId: 9,
        bookingDate: '2026-12-22',
        startHour: 18,
        minutes: 90,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
      }),
    });
    assert.equal(bookRes.status, 201);
    const bookCall = calls.find((c) => c.type === 'createBooking');
    assert.equal(bookCall.payload.paymentMethod, 'AT_FIELD');
    assert.equal(bookCall.payload.hour, 18);
    assert.equal(bookCall.payload.minutes, 90);
  });

  it('delegates unlock and cancel to bookingService.cancelBooking with code validation and Idempotency-Key', async () => {
    const missingCode = await fetch(base + '/slots/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + customerToken },
      body: JSON.stringify({}),
    });
    assert.equal(missingCode.status, 400);

    const nonTempLock = await fetch(base + '/slots/unlock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ownerToken },
      body: JSON.stringify({ bookingCode: 'VNUA-CONFIRMED' }),
    });
    assert.equal(nonTempLock.status, 409);

    calls.length = 0;
    const unlockRes = await fetch(base + '/slots/unlock', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + customerToken,
        'Idempotency-Key': '11111111-1111-4111-8111-111111111111',
      },
      body: JSON.stringify({ code: 'vnua-1001', reason: 'Đổi giờ' }),
    });
    assert.equal(unlockRes.status, 200);
    const unlockCancelCall = calls.find((c) => c.type === 'cancelBooking');
    assert.equal(unlockCancelCall.code, 'VNUA-1001');
    assert.equal(unlockCancelCall.idempotencyKey, '11111111-1111-4111-8111-111111111111');

    calls.length = 0;
    const cancelRes = await fetch(base + '/slots/cancel', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + customerToken,
      },
      body: JSON.stringify({ bookingCode: 'vnua-1002', reason: 'Bận' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelCall = calls.find((c) => c.type === 'cancelBooking');
    assert.equal(cancelCall.code, 'VNUA-1002');
  });
});
