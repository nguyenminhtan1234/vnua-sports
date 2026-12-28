import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createBookingService } from '../src/services/booking.service.js';
import { createPricingService } from '../src/services/pricing.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports_lifecycle';

function createLifecycleMockStore() {
  const fields = [{ id: 1, name: 'Sân 7 người - A1', status: 'AVAILABLE' }];
  const bookings = [];
  const bookingLines = [];
  const bookingExtras = [];
  const bookingSlots = [];
  const payments = [];
  let nextBookingId = 1;
  let nextLineId = 1;
  let nextExtraId = 1;
  let nextSlotId = 1;
  let nextPaymentId = 1;

  const query = async (sql, params = []) => {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (
      norm.startsWith('SELECT id, name, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1') ||
      norm.startsWith('SELECT id, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1')
    ) {
      return { rows: fields.filter((f) => f.id === params[0]) };
    }

    if (norm.startsWith('SELECT bs.id, bs.slot_index, bs.status, b.id AS booking_id, b.hold_expires_at FROM booking_slots bs')) {
      const [fieldId, bookingDate, ...slotIndices] = params;
      return {
        rows: bookingSlots
          .filter(
            (s) =>
              s.field_id === fieldId &&
              s.booking_date === bookingDate &&
              slotIndices.includes(s.slot_index)
          )
          .map((s) => {
            const b = bookings.find((bk) => bk.id === s.booking_id);
            return {
              id: s.id,
              slot_index: s.slot_index,
              status: s.status,
              booking_id: b.id,
              hold_expires_at: b.hold_expires_at,
            };
          }),
      };
    }

    if (norm.startsWith("UPDATE bookings SET status = 'EXPIRED'")) {
      const updatedRows = [];
      for (const b of bookings) {
        if (params.includes(b.id)) {
          b.status = 'EXPIRED';
          b.updated_at = new Date();
          updatedRows.push(b);
        }
      }
      return { rows: updatedRows };
    }

    if (norm.includes('slot_index < @p2')) {
      for (let i = bookingSlots.length - 1; i >= 0; i--) {
        if (bookingSlots[i].booking_id === params[0] && bookingSlots[i].slot_index < params[1]) bookingSlots.splice(i, 1);
      }
      return { rows: [] };
    }

    if (norm.startsWith('DELETE FROM booking_slots WHERE booking_id')) {
      for (let i = bookingSlots.length - 1; i >= 0; i--) {
        if (params.includes(bookingSlots[i].booking_id)) {
          bookingSlots.splice(i, 1);
        }
      }
      return { rows: [] };
    }

    if (norm.startsWith('INSERT INTO bookings')) {
      const [
        code, userId, fieldId, bookingDate, startHour, minutes, status, paymentMethod,
        holdExpiresAt, contactName, contactPhone, contactEmail, originalTotal, deposit, total, paid,
      ] = params;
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
        cancel_reason: null,
        contact_name: contactName,
        contact_phone: contactPhone,
        contact_email: contactEmail,
        original_total: originalTotal,
        deposit,
        total,
        paid,
        checked_in_at: null,
        checked_out_at: null,
        created_at: new Date(),
        updated_at: new Date(),
      };
      bookings.push(booking);
      return { rows: [booking] };
    }

    if (norm.startsWith('INSERT INTO dbo.booking_lines')) {
      const [bookingId, startSlot, slotCount, rateIndex, unitPrice, amount] = params;
      const line = {
        id: nextLineId++,
        booking_id: bookingId,
        start_slot: startSlot,
        slot_count: slotCount,
        rate_index: rateIndex,
        unit_price: unitPrice,
        amount,
      };
      bookingLines.push(line);
      return { rows: [line] };
    }

    if (norm.startsWith("DELETE FROM dbo.booking_extras WHERE booking_id = @p1 AND phase = 'ON_SITE'")) {
      for (let i = bookingExtras.length - 1; i >= 0; i--) {
        if (bookingExtras[i].booking_id === params[0] && bookingExtras[i].phase === 'ON_SITE') {
          bookingExtras.splice(i, 1);
        }
      }
      return { rows: [] };
    }

    if (norm.startsWith('INSERT INTO dbo.booking_extras')) {
      const [bookingId, serviceId, nameSnapshot, unitPrice, quantity] = params;
      const phase = norm.includes("'ON_SITE'") ? 'ON_SITE' : 'PREORDER';
      const extra = {
        id: nextExtraId++,
        booking_id: bookingId,
        service_id: serviceId,
        name_snapshot: nameSnapshot,
        unit_price: unitPrice,
        quantity,
        phase,
      };
      bookingExtras.push(extra);
      return { rows: [extra] };
    }

    if (norm.startsWith('INSERT INTO booking_slots')) {
      const [bookingId, fieldId, bookingDate, slotIndex, status, activeSlotKey] = params;
      const slot = {
        id: nextSlotId++,
        booking_id: bookingId,
        field_id: fieldId,
        booking_date: bookingDate,
        slot_index: slotIndex,
        status,
        active_slot_key: activeSlotKey,
      };
      bookingSlots.push(slot);
      return { rows: [slot] };
    }

    if (norm.startsWith('SELECT id, field_id, user_id FROM bookings WHERE code = @p1')) {
      return {
        rows: bookings
          .filter((b) => b.code === params[0])
          .map((b) => ({ id: b.id, field_id: b.field_id, user_id: b.user_id })),
      };
    }

    if (norm.includes('FROM bookings WITH (UPDLOCK, ROWLOCK) WHERE id = @p1')) {
      return { rows: bookings.filter((b) => b.id === params[0]) };
    }

    if (norm.includes('FROM bookings b') && norm.includes('WHERE b.code = @p1')) {
      const found = bookings.find((b) => b.code === params[0]);
      if (!found) return { rows: [] };
      const f = fields.find((fl) => fl.id === found.field_id);
      return { rows: [{ ...found, field_name: f?.name ?? null }] };
    }

    if (norm.includes('FROM bookings b') && norm.includes('WHERE b.id = @p1')) {
      const found = bookings.find((b) => b.id === params[0]);
      if (!found) return { rows: [] };
      const f = fields.find((fl) => fl.id === found.field_id);
      return { rows: [{ ...found, field_name: f?.name ?? null }] };
    }

    if (norm.startsWith('SELECT id, booking_id, start_slot, slot_count, rate_index, unit_price, amount FROM dbo.booking_lines')) {
      return {
        rows: bookingLines
          .filter((l) => params.includes(l.booking_id))
          .sort((a, b) => a.start_slot - b.start_slot),
      };
    }

    if (norm.startsWith('SELECT id, booking_id, service_id, name_snapshot, unit_price, quantity, phase FROM dbo.booking_extras')) {
      return { rows: bookingExtras.filter((e) => params.includes(e.booking_id)) };
    }

    if (norm.startsWith('SELECT id, booking_id, kind, amount, method, status, request_id FROM dbo.payments')) {
      return { rows: payments.filter((p) => p.request_id === params[0]) };
    }

    if (norm.startsWith('SELECT booking_id, kind, amount, method, occurred_at FROM dbo.payments')) {
      return { rows: payments.filter(p => params.includes(p.booking_id) && p.status === 'SUCCESS') };
    }

    if (norm.startsWith('INSERT INTO dbo.payments')) {
      const [bookingId, kind, amount, method, recordedBy, requestId] = params;
      if (payments.some((p) => p.request_id === requestId)) {
        const err = new Error('Violation of UNIQUE KEY constraint UQ_payments_request');
        err.number = 2627;
        throw err;
      }
      const payment = {
        id: nextPaymentId++,
        booking_id: bookingId,
        kind,
        amount,
        method,
        status: 'SUCCESS',
        occurred_at: new Date(),
        recorded_by: recordedBy,
        request_id: requestId,
      };
      payments.push(payment);
      return { rows: [payment] };
    }

    if (norm.startsWith("SELECT id FROM bookings WITH (UPDLOCK, ROWLOCK) WHERE field_id = @p1 AND status = 'IN_USE'")) {
      const [fieldId, bookingId] = params;
      return {
        rows: bookings
          .filter((b) => b.field_id === fieldId && b.status === 'IN_USE' && b.id !== bookingId)
          .map((b) => ({ id: b.id })),
      };
    }

    if (norm.startsWith('UPDATE bookings SET')) {
      const booking = bookings.find((b) => b.id === params[0]);
      if (!booking) return { rows: [] };

      if (norm.includes("status = 'CONFIRMED', paid = @p2")) {
        booking.status = 'CONFIRMED';
        booking.paid = params[1];
        booking.hold_expires_at = null;
      } else if (norm.includes("SET status = 'CONFIRMED'")) {
        booking.status = 'CONFIRMED';
      } else if (norm.includes("SET paid = @p2, status = 'COMPLETED'")) {
        booking.status = 'COMPLETED';
        booking.paid = params[1];
      } else if (norm.includes('SET paid = @p2')) {
        booking.paid = params[1];
      } else if (norm.includes("SET status = 'IN_USE'")) {
        booking.status = 'IN_USE';
        booking.checked_in_at = new Date();
      } else if (norm.includes('SET total = @p2')) {
        booking.total = params[1];
      } else if (norm.includes('SET status = @p2, checked_out_at = @p3')) {
        booking.status = params[1];
        booking.checked_out_at = params[2];
      } else if (norm.includes("SET status = 'CANCELLED'")) {
        booking.status = 'CANCELLED';
        booking.paid = params[1];
        booking.cancel_reason = params[2];
        booking.hold_expires_at = null;
      }
      booking.updated_at = new Date();
      return { rows: [booking] };
    }

    if (norm.startsWith('UPDATE booking_slots SET status =')) {
      for (const s of bookingSlots) {
        if (s.booking_id === params[0]) {
          s.status = norm.includes("'IN_USE'") ? 'IN_USE' : 'BOOKED';
        }
      }
      return { rows: [] };
    }

    throw new Error(`Unsupported SQL in lifecycle mock: ${norm}`);
  };

  const txFactory = async () => ({
    async begin() {},
    async commit() {},
    async rollback() {},
    release() {},
    query,
  });

  return { db: { query }, txFactory, bookings, payments, bookingSlots };
}

describe('Booking State Machine, ON_SITE Extras & Payment Idempotency', () => {
  let server;
  let baseUrl;
  let ownerToken;
  let customer1Token;
  let customer2Token;
  let store;
  let currentTime;

  it('rejects past starts, non-30 minute steps and single-slot bookings in both formats', async () => {
    for (const window of [
      { date: '2026-12-25', hour: 20, minutes: 60 }, { hour: 7.5, minutes: 60 },
      { timeSlotIds: [1, 2] }, { timeSlotIds: [8] }, { hour: 10, minutes: 30 }, { hour: 12, minutes: 65 },
    ]) {
      const res = await fetch(`${baseUrl}/bookings`, {
        method: 'POST', headers: { Authorization: `Bearer ${customer1Token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ fieldId: 1, date: '2026-12-26', contactName: 'Test', contactPhone: '0900000000', ...window }),
      });
      assert.equal(res.status, 400, JSON.stringify(window));
    }
    assert.equal(store.bookings.length, 0);
  });

  before(async () => {
    currentTime = new Date('2026-12-26T08:00:00+07:00');
    store = createLifecycleMockStore();
    const bookingService = createBookingService(store.txFactory, {
      db: store.db,
      pricingService: createPricingService(),
      now: () => currentTime,
    });
    const app = createApp({ bookingService });

    ownerToken = jwt.sign({ sub: 1, email: 'owner@vnuasports.vn', role: 'OWNER' }, process.env.JWT_SECRET);
    customer1Token = jwt.sign({ sub: 10, email: 'sv1@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET);
    customer2Token = jwt.sign({ sub: 11, email: 'sv2@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET);

    await new Promise((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('rejects incomplete or invalid price confirmations without creating a booking', async () => {
    for (const expectedBill of [null, {}, { total: 250000 }, { total: -1, deposit: 0 },
      { total: 250000, deposit: '75000' }, { total: 250000.5, deposit: 75000 }]) {
      const response = await fetch(`${baseUrl}/bookings`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${customer1Token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fieldId: 1, date: '2026-12-26', hour: 10, minutes: 60,
          contactName: 'Test', contactPhone: '0900000000', expectedBill,
        }),
      });
      assert.equal(response.status, 400);
    }
    assert.equal(store.bookings.length, 0);
  });

  it('returns the current bill without reserving slots when the total or deposit changed', async () => {
    for (const paymentMethod of ['AT_FIELD', 'QR_TRANSFER']) {
      for (const expectedBill of [{ total: 260000, deposit: 81000 }, { total: 270000, deposit: 78000 }]) {
        const response = await fetch(`${baseUrl}/bookings`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${customer1Token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            fieldId: 1, date: '2026-12-26', hour: 10, minutes: 60,
            contactName: 'Test', contactPhone: '0900000000',
            extras: [{ serviceId: 1, count: 2 }], paymentMethod, expectedBill,
          }),
        });
        assert.equal(response.status, 409);
        const { errors } = await response.json();
        assert.equal(errors.code, 'PRICE_CHANGED');
        assert.equal(errors.bill.total, 270000);
        assert.equal(errors.bill.deposit, 81000);
        assert.deepEqual(errors.bill.lines.map(line => line.cost), [250000, 20000]);
      }
    }
    assert.equal(store.bookings.length, 0);
    assert.equal(store.bookingSlots.length, 0);
    assert.equal(store.payments.length, 0);
  });

  it('completes AT_FIELD lifecycle with idempotent deposit/collect-payment and ON_SITE extras overwrite', async () => {
    // 1. Create AT_FIELD booking with PREORDER extras
    const createRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 10,
        minutes: 60,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        extras: [{ serviceId: 1, count: 2 }], // 20.000đ
        expectedBill: { total: 270000, deposit: 81000 },
        paymentMethod: 'AT_FIELD',
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()).data;
    assert.equal(created.status, 'PENDING_CONFIRMATION');
    // 2026-12-26 is Saturday, 10:00 -> 250.000 + 20.000 = 270.000; deposit 30% = 81.000
    assert.equal(created.total, 270000);
    assert.equal(created.deposit, 81000);
    assert.equal(created.paid, 0);

    // CUSTOMER cannot confirm or record deposit
    const custConfirm = await fetch(`${baseUrl}/bookings/${created.code}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${customer1Token}` },
    });
    assert.equal(custConfirm.status, 403);

    // 2. OWNER confirms
    const confirmRes = await fetch(`${baseUrl}/bookings/${created.code}/confirm`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(confirmRes.status, 200);
    assert.equal((await confirmRes.json()).data.status, 'CONFIRMED');

    // Cannot check-in before deposit
    const earlyCheckIn = await fetch(`${baseUrl}/bookings/${created.code}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(earlyCheckIn.status, 409);

    // 3. OWNER records deposit twice with same Idempotency-Key
    const depositKey = crypto.randomUUID();
    const dep1 = await fetch(`${baseUrl}/bookings/${created.code}/deposit`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'Idempotency-Key': depositKey,
      },
      body: JSON.stringify({ paymentMethod: 'AT_FIELD' }),
    });
    assert.equal(dep1.status, 200);
    const receipt = (await dep1.json()).data;
    assert.equal(receipt.paid, 81000);
    assert.equal(receipt.payments[0].kind, 'DEPOSIT');
    assert.equal(receipt.payments[0].amount, 81000);
    assert.ok(!('request_id' in receipt.payments[0]));

    const dep2 = await fetch(`${baseUrl}/bookings/${created.code}/deposit`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'Idempotency-Key': depositKey,
      },
      body: JSON.stringify({ paymentMethod: 'AT_FIELD' }),
    });
    assert.equal(dep2.status, 200);
    assert.equal((await dep2.json()).data.paid, 81000);
    assert.equal(store.payments.filter((p) => p.kind === 'DEPOSIT').length, 1);

    // 4. OWNER check-in -> IN_USE
    const checkInRes = await fetch(`${baseUrl}/bookings/${created.code}/check-in`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(checkInRes.status, 200);
    assert.deepEqual(store.bookingSlots.map(s => s.slot_index).sort((a,b) => a-b), [4,5,6,7,8,9]);
    assert.equal((await checkInRes.json()).data.status, 'IN_USE');

    // 5. OWNER updates ON_SITE extras twice (overwrites, does not double-count, keeps deposit/paid)
    await fetch(`${baseUrl}/bookings/${created.code}/extras`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ items: [{ serviceId: 3, count: 1 }] }),
    });
    const extrasRes = await fetch(`${baseUrl}/bookings/${created.code}/extras`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ items: [{ serviceId: 2, count: 3 }] }), // 3 * 5.000 = 15.000đ
    });
    assert.equal(extrasRes.status, 200);
    const afterExtras = (await extrasRes.json()).data;
    assert.equal(afterExtras.total, 285000);
    assert.equal(afterExtras.deposit, 81000);
    assert.equal(afterExtras.paid, 81000);

    // 6. OWNER check-out -> PENDING_PAYMENT
    const checkOutRes = await fetch(`${baseUrl}/bookings/${created.code}/check-out`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(checkOutRes.status, 200);
    assert.deepEqual(store.bookingSlots.map(s => s.slot_index), [8, 9]);
    assert.equal((await checkOutRes.json()).data.status, 'PENDING_PAYMENT');

    // 7. OWNER collect-payment idempotently -> COMPLETED
    const collectKey = crypto.randomUUID();
    const col1 = await fetch(`${baseUrl}/bookings/${created.code}/collect-payment`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'Idempotency-Key': collectKey,
      },
      body: JSON.stringify({ paymentMethod: 'AT_FIELD' }),
    });
    assert.equal(col1.status, 200);
    const col1Data = (await col1.json()).data;
    assert.equal(col1Data.status, 'COMPLETED');
    assert.equal(col1Data.paid, 285000);

    const col2 = await fetch(`${baseUrl}/bookings/${created.code}/collect-payment`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
        'Idempotency-Key': collectKey,
      },
      body: JSON.stringify({ paymentMethod: 'AT_FIELD' }),
    });
    assert.equal(col2.status, 200);
    assert.equal(store.payments.filter((p) => p.kind === 'BALANCE').length, 1);
  });

  it('handles QR expiry (409) and cancellation with REFUND + ownership check (403)', async () => {
    const qrRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 14,
        minutes: 60,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        paymentMethod: 'QR_TRANSFER',
      }),
    });
    assert.equal(qrRes.status, 201);
    const qrBooking = (await qrRes.json()).data;

    // Customer2 cannot cancel Customer1's booking
    const forbiddenCancel = await fetch(`${baseUrl}/bookings/${qrBooking.code}/cancel`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${customer2Token}` },
    });
    assert.equal(forbiddenCancel.status, 403);

    // OWNER confirms QR -> CONFIRMED + DEPOSIT payment
    const confirmQr = await fetch(`${baseUrl}/bookings/${qrBooking.code}/confirm-qr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(confirmQr.status, 200);
    assert.equal((await confirmQr.json()).data.status, 'CONFIRMED');

    // Customer1 cannot self-cancel after deposit is paid (409) -> OWNER cancels with REFUND
    const custCancelPaid = await fetch(`${baseUrl}/bookings/${qrBooking.code}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${customer1Token}`,
      },
      body: JSON.stringify({ reason: 'Đổi lịch' }),
    });
    assert.equal(custCancelPaid.status, 409);

    const cancelRes = await fetch(`${baseUrl}/bookings/${qrBooking.code}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${ownerToken}`,
      },
      body: JSON.stringify({ reason: 'Khách đổi lịch, hoàn cọc' }),
    });
    assert.equal(cancelRes.status, 200);
    const cancelledData = (await cancelRes.json()).data;
    assert.equal(cancelledData.status, 'CANCELLED');
    assert.equal(cancelledData.paid, 0);
    assert.equal(cancelledData.remaining, 0);
    assert.equal(cancelledData.bill.remaining, 0);
    assert.deepEqual(cancelledData.payments.map(p => p.kind), ['DEPOSIT', 'REFUND']);
    assert.equal(store.payments.some((p) => p.booking_id === qrBooking.id && p.kind === 'REFUND'), true);

    // Create another QR booking and advance time past 10 minutes -> confirm-qr returns 409
    const qr2Res = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 16,
        minutes: 60,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        paymentMethod: 'QR_TRANSFER',
      }),
    });
    const qr2 = (await qr2Res.json()).data;

    currentTime = new Date(currentTime.getTime() + 11 * 60 * 1000);
    const expiredConfirm = await fetch(`${baseUrl}/bookings/${qr2.code}/confirm-qr`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(expiredConfirm.status, 409);
  });

  it('enforces GET /bookings/:code RBAC, concurrent lazy expiry, and preserves paid bookings', async () => {
    // 1. Unauthenticated -> 401, unknown code -> 404
    const unauth = await fetch(`${baseUrl}/bookings/VNUA-UNKNOWN`);
    assert.equal(unauth.status, 401);

    const missing = await fetch(`${baseUrl}/bookings/VNUA-UNKNOWN`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(missing.status, 404);

    // 2. Create QR booking at 18:00, advance past 10m, then fire concurrent GET /bookings/:code
    const qrRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 18,
        minutes: 60,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        paymentMethod: 'QR_TRANSFER',
      }),
    });
    assert.equal(qrRes.status, 201);
    const qr = (await qrRes.json()).data;

    // Customer2 -> 403, OWNER -> 200
    const cust2Get = await fetch(`${baseUrl}/bookings/${qr.code}`, {
      headers: { Authorization: `Bearer ${customer2Token}` },
    });
    assert.equal(cust2Get.status, 403);

    currentTime = new Date(currentTime.getTime() + 11 * 60 * 1000);
    const concurrentGets = await Promise.all([
      fetch(`${baseUrl}/bookings/${qr.code}`, { headers: { Authorization: `Bearer ${customer1Token}` } }),
      fetch(`${baseUrl}/bookings/${qr.code}`, { headers: { Authorization: `Bearer ${ownerToken}` } }),
    ]);
    for (const r of concurrentGets) {
      assert.equal(r.status, 200);
      const body = (await r.json()).data;
      assert.equal(body.status, 'EXPIRED');
      assert.equal(body.remaining, 0);
      assert.equal(body.bill.remaining, 0);
    }

    // 3. PENDING_CONFIRMATION with paid > 0 must NOT expire after play end time
    const atFieldRes = await fetch(`${baseUrl}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customer1Token}` },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-26',
        hour: 20,
        minutes: 60,
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        paymentMethod: 'AT_FIELD',
      }),
    });
    assert.equal(atFieldRes.status, 201);
    const atField = (await atFieldRes.json()).data;

    await fetch(`${baseUrl}/bookings/${atField.code}/deposit`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ paymentMethod: 'AT_FIELD' }),
    });

    currentTime = new Date('2026-12-27T08:00:00+07:00');
    const paidGet = await fetch(`${baseUrl}/bookings/${atField.code}`, {
      headers: { Authorization: `Bearer ${customer1Token}` },
    });
    assert.equal(paidGet.status, 200);
    const paidData = (await paidGet.json()).data;
    assert.equal(paidData.status, 'PENDING_CONFIRMATION');
    assert.ok(paidData.paid > 0);
  });
});
