import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createBookingService } from '../src/services/booking.service.js';
import { createScheduleService } from '../src/services/schedule.service.js';
import {
  calculateBill,
  createPricingService,
  DEFAULT_FIELD_RATES,
  getRateIndex,
  validateFieldRates,
} from '../src/services/pricing.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports_pricing';

function createMockTxFactory() {
  const fields = [{ id: 1, status: 'AVAILABLE' }, { id: 2, status: 'AVAILABLE' }];
  const bookings = [];
  const bookingSlots = [];
  let nextBookingId = 1;
  let nextSlotId = 1;

  return async function createTx() {
    return {
      async begin() {},
      async commit() {},
      async rollback() {},
      release() {},
      async query(sql, params = []) {
        const norm = sql.replace(/\s+/g, ' ').trim();
        if (norm.startsWith('SELECT id, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1')) {
          return { rows: fields.filter((f) => f.id === params[0]) };
        }
        if (norm.startsWith('SELECT bs.id, bs.slot_index, bs.status, b.id AS booking_id, b.hold_expires_at FROM booking_slots bs')) {
          const [fieldId, bookingDate, ...slotIndices] = params;
          return {
            rows: bookingSlots
              .filter((s) => s.field_id === fieldId && s.booking_date === bookingDate && slotIndices.includes(s.slot_index))
              .map((s) => {
                const b = bookings.find((bk) => bk.id === s.booking_id);
                return { id: s.id, slot_index: s.slot_index, status: s.status, booking_id: b.id, hold_expires_at: b.hold_expires_at };
              }),
          };
        }
        if (norm.startsWith('INSERT INTO bookings')) {
          const [code, userId, fieldId, bookingDate, startHour, minutes, status, paymentMethod, holdExpiresAt] = params;
          const booking = {
            id: nextBookingId++,
            code,
            user_id: userId,
            field_id: fieldId,
            booking_date: bookingDate,
            start_hour: startHour,
            minutes,
            status,
            payment_method: paymentMethod,
            hold_expires_at: holdExpiresAt,
            created_at: new Date(),
          };
          bookings.push(booking);
          return { rows: [booking] };
        }
        if (norm.startsWith('INSERT INTO booking_slots')) {
          const [bookingId, fieldId, bookingDate, slotIndex, status, activeSlotKey] = params;
          const slot = { id: nextSlotId++, booking_id: bookingId, field_id: fieldId, booking_date: bookingDate, slot_index: slotIndex, status, active_slot_key: activeSlotKey };
          bookingSlots.push(slot);
          return { rows: [slot] };
        }
        throw new Error(`Unsupported SQL in mock: ${norm}`);
      },
    };
  };
}

describe('Pricing Service (Single Source of Truth)', () => {
  const vnua1Rates = [...DEFAULT_FIELD_RATES[1]]; // [200000, 250000, 300000, 250000, 300000, 400000]

  it('calculates weekday normal and golden hour rate indices safely', () => {
    // 2026-12-22 is Tuesday (weekday)
    assert.equal(getRateIndex('2026-12-22', 6), 0);
    assert.equal(getRateIndex('2026-12-22', 15.5), 0);
    assert.equal(getRateIndex('2026-12-22', 16), 1);
    assert.equal(getRateIndex('2026-12-22', 17.5), 1);
    assert.equal(getRateIndex('2026-12-22', 18), 2);
    assert.equal(getRateIndex('2026-12-22', 21.5), 2);
  });

  it('calculates weekend (Saturday & Sunday) rate indices independent of server timezone', () => {
    // 2026-12-26 = Saturday, 2026-12-27 = Sunday
    assert.equal(getRateIndex('2026-12-26', 10), 3);
    assert.equal(getRateIndex('2026-12-26', 17), 4);
    assert.equal(getRateIndex('2026-12-26', 19), 5);
    assert.equal(getRateIndex('2026-12-27', 6), 3);
    assert.equal(getRateIndex('2026-12-27', 16.5), 4);
    assert.equal(getRateIndex('2026-12-27', 20), 5);
  });

  it('matches frontend/README-FE.md golden case: VNUA 1 weekday 17:30-19:00 with and without extras', () => {
    const noExtras = calculateBill({
      rates: vnua1Rates,
      date: '2026-12-22',
      hour: 17.5,
      minutes: 90,
    });
    assert.equal(noExtras.lines.length, 2);
    assert.equal(noExtras.lines[0].label, '17:30 – 18:00');
    assert.equal(noExtras.lines[0].cost, 125000);
    assert.equal(noExtras.lines[0].isGoldenHour, true);
    assert.equal(noExtras.lines[1].label, '18:00 – 19:00');
    assert.equal(noExtras.lines[1].cost, 300000);
    assert.equal(noExtras.total, 425000);
    assert.equal(noExtras.deposit, 127500);
    assert.equal(noExtras.remaining, 297500);

    const withExtras = calculateBill({
      rates: vnua1Rates,
      date: '2026-12-22',
      hour: 17.5,
      minutes: 90,
      extras: [
        { serviceId: 1, count: 2, price: 1 }, // Client fake price MUST be ignored
        { serviceId: 3, count: 1, price: 0 },
      ],
    });
    assert.equal(withExtras.total, 465000);
    assert.equal(withExtras.deposit, 139500);
    assert.equal(withExtras.remaining, 325500);
  });

  it('validates invalid rates (422) and invalid date/duration/window (400)', () => {
    assert.throws(() => validateFieldRates([200000, 250000]), (err) => err.statusCode === 422);
    assert.throws(() => validateFieldRates([500, 250000, 300000, 250000, 300000, 400000]), (err) => err.statusCode === 422);
    assert.throws(() => validateFieldRates([200500, 250000, 300000, 250000, 300000, 400000]), (err) => err.statusCode === 422);

    assert.throws(() => calculateBill({ rates: vnua1Rates, date: '2026-13-40', hour: 10, minutes: 60 }), (err) => err.statusCode === 400);
    assert.throws(() => calculateBill({ rates: vnua1Rates, date: '2026-12-22', hour: 10, minutes: 30 }), (err) => err.statusCode === 400);
    assert.throws(() => calculateBill({ rates: vnua1Rates, date: '2026-12-22', hour: 10, minutes: 75 }), (err) => err.statusCode === 400);
    assert.throws(() => calculateBill({ rates: vnua1Rates, date: '2026-12-22', hour: 21.5, minutes: 60 }), (err) => err.statusCode === 400);
  });
});

describe('Pricing API consistency, snapshot immutability & anti-tampering', () => {
  let server;
  let baseUrl;
  let token;
  let pricingService;

  before(async () => {
    pricingService = createPricingService();
    const bookingService = createBookingService(createMockTxFactory(), { pricingService });
    const scheduleService = createScheduleService({ pricingService });
    const app = createApp({ bookingService, scheduleService, pricingService });

    token = jwt.sign({ sub: 3, email: 'sinhvien1@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        baseUrl = `http://127.0.0.1:${server.address().port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns dynamic normal/golden hour price in GET /api/schedule', async () => {
    const res = await fetch(`${baseUrl}/schedule?date=2026-12-22&courtId=1`);
    const body = await res.json();
    assert.equal(res.status, 200);

    const morningSlot = body.data.courts[0].slots.find((s) => s.slotId === 'slot-09');
    const goldenSlot = body.data.courts[0].slots.find((s) => s.slotId === 'slot-18');
    assert.equal(morningSlot.price, 200000);
    assert.equal(morningSlot.isGoldenHour, false);
    assert.equal(goldenSlot.price, 300000);
    assert.equal(goldenSlot.isGoldenHour, true);
  });

  it('keeps quote === create booking === get booking snapshot even after rates change and ignores fake client totals', async () => {
    const quoteRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-22',
        hour: 17.5,
        minutes: 90,
        extras: [{ serviceId: 1, count: 2 }, { serviceId: 3, count: 1 }],
      }),
    });
    const quoteBody = await quoteRes.json();
    assert.equal(quoteRes.status, 200);
    assert.equal(quoteBody.data.bill.total, 465000);

    // Client tries to spoof total=1000 & deposit=300
    const createRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-22',
        hour: 17.5,
        minutes: 90,
        extras: [{ serviceId: 1, count: 2 }, { serviceId: 3, count: 1 }],
        paymentMethod: 'QR_TRANSFER',
        total: 1000,
        deposit: 300,
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.deepEqual(createBody.data.bill, quoteBody.data.bill);

    // Owner updates field rates AFTER booking is created
    pricingService.setFieldRates(1, [500000, 600000, 700000, 600000, 700000, 800000]);

    // Existing booking MUST still return original snapshot bill
    const getRes = await fetch(`${baseUrl}/bookings/${createBody.data.code}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const getBody = await getRes.json();
    assert.equal(getRes.status, 200);
    assert.deepEqual(getBody.data.bill, quoteBody.data.bill);
    assert.equal(getBody.data.total, 465000);
    assert.equal(getBody.data.deposit, 139500);

    // New quote reflects updated rates
    const newQuoteRes = await fetch(`${baseUrl}/pricing/quote?fieldId=1&date=2026-12-22&hour=18&minutes=60`);
    const newQuoteBody = await newQuoteRes.json();
    assert.equal(newQuoteRes.status, 200);
    assert.equal(newQuoteBody.data.bill.total, 700000);
  });

  it('returns 404 when quoting a non-existent field', async () => {
    const res = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fieldId: 999, date: '2026-12-22', hour: 10, minutes: 60 }),
    });
    assert.equal(res.status, 404);
  });
});
