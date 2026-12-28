import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createBookingService } from '../src/services/booking.service.js';
import {
  calculateBill,
  createPricingService,
  defaultRatesForType,
  getRateIndex,
  validateFieldRates,
} from '../src/services/pricing.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports_pricing';

function createMockTxFactory() {
  const fields = [
    { id: 1, name: 'Sân 7 người - A1', status: 'AVAILABLE' },
    { id: 2, name: 'Sân 5 người - B1', status: 'AVAILABLE' },
  ];
  const bookings = [];
  const bookingLines = [];
  const bookingExtras = [];
  const bookingSlots = [];
  let nextBookingId = 1;
  let nextLineId = 1;
  let nextExtraId = 1;
  let nextSlotId = 1;

  return async function createTx() {
    return {
      async begin() {},
      async commit() {},
      async rollback() {},
      release() {},
      async query(sql, params = []) {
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
              .filter((s) => s.field_id === fieldId && s.booking_date === bookingDate && slotIndices.includes(s.slot_index))
              .map((s) => {
                const b = bookings.find((bk) => bk.id === s.booking_id);
                return { id: s.id, slot_index: s.slot_index, status: s.status, booking_id: b.id, hold_expires_at: b.hold_expires_at };
              }),
          };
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
        if (norm.startsWith('INSERT INTO dbo.booking_extras')) {
          const [bookingId, serviceId, nameSnapshot, unitPrice, quantity] = params;
          const extra = {
            id: nextExtraId++,
            booking_id: bookingId,
            service_id: serviceId,
            name_snapshot: nameSnapshot,
            unit_price: unitPrice,
            quantity,
            phase: 'PREORDER',
          };
          bookingExtras.push(extra);
          return { rows: [extra] };
        }
        if (norm.startsWith('INSERT INTO booking_slots')) {
          const [bookingId, fieldId, bookingDate, slotIndex, status, activeSlotKey] = params;
          const slot = { id: nextSlotId++, booking_id: bookingId, field_id: fieldId, booking_date: bookingDate, slot_index: slotIndex, status, active_slot_key: activeSlotKey };
          bookingSlots.push(slot);
          return { rows: [slot] };
        }
        if (norm.startsWith('SELECT id, field_id, user_id FROM bookings WHERE code = @p1')) {
          return { rows: bookings.filter((b) => b.code === params[0]).map((b) => ({ id: b.id, field_id: b.field_id, user_id: b.user_id })) };
        }
        if (norm.includes('FROM bookings b') && norm.includes('WHERE b.code = @p1')) {
          const found = bookings.find((b) => b.code === params[0]);
          if (!found) return { rows: [] };
          const f = fields.find((fl) => fl.id === found.field_id);
          return { rows: [{ ...found, field_name: f?.name ?? null }] };
        }
        if (norm.startsWith('SELECT id, booking_id, start_slot, slot_count, rate_index, unit_price, amount FROM dbo.booking_lines')) {
          return { rows: bookingLines.filter((l) => l.booking_id === params[0]).sort((a, b) => a.start_slot - b.start_slot) };
        }
        if (norm.startsWith('SELECT id, booking_id, service_id, name_snapshot, unit_price, quantity, phase FROM dbo.booking_extras')) {
          return { rows: bookingExtras.filter((e) => e.booking_id === params[0]) };
        }
        if (norm.includes('FROM dbo.payments')) return { rows: [] };
        throw new Error(`Unsupported SQL in mock: ${norm}`);
      },
    };
  };
}

describe('Pricing Service (Single Source of Truth)', () => {
  const vnua1Rates = defaultRatesForType('7v7'); // [200000, 250000, 300000, 250000, 300000, 400000]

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
    const bookingService = createBookingService(createMockTxFactory(), {
      pricingService, now: () => new Date('2026-12-21T00:00:00+07:00'),
    });
    const app = createApp({ bookingService, pricingService });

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

  it('prices the same 11v11 field independently of its database ID', async () => {
    const { pricingService: sqlPricing } = await import('../src/services/pricing.service.js');
    for (const id of [1, 3, 22]) {
      const db = { query: async sql => ({ rows: sql.includes('field_rates') ? [] : [{ id, type: '11v11' }] }) };
      assert.deepEqual(await sqlPricing.getFieldRates(id, db), [350000, 400000, 500000, 400000, 500000, 600000]);
    }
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
        contactName: 'Nguyễn Minh Anh',
        contactPhone: '0900000000',
        extras: [{ serviceId: 1, count: 2 }, { serviceId: 3, count: 1 }],
        paymentMethod: 'QR_TRANSFER',
        total: 1000,
        deposit: 300,
      }),
    });
    const createBody = await createRes.json();
    assert.equal(createRes.status, 201);
    assert.deepEqual(createBody.data.bill, { ...quoteBody.data.bill, remaining: 465000 });

    // Owner updates field rates AFTER booking is created
    pricingService.setFieldRates(1, [500000, 600000, 700000, 600000, 700000, 800000]);

    // Existing booking MUST still return original snapshot bill
    const getRes = await fetch(`${baseUrl}/bookings/${createBody.data.code}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const getBody = await getRes.json();
    assert.equal(getRes.status, 200);
    assert.deepEqual(getBody.data.bill, createBody.data.bill);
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

describe('Pricing DB-backed Quote, Lazy Services Query & Validation', () => {
  let server;
  let baseUrl;
  let servicesQueryCount = 0;
  let currentRates = [200000, 250000, 300000, 250000, 300000, 400000];
  let currentServices = [
    { id: 1, name: 'Nước uống', price: 10000, isActive: true },
    { id: 2, name: 'Áo tập', price: 5000, isActive: false },
  ];

  before(async () => {
    const dbPricingService = createPricingService({
      getFieldRates: async (fieldId) => (fieldId === 1 ? [...currentRates] : null),
      getServices: async () => {
        servicesQueryCount += 1;
        return currentServices.map((s) => ({ ...s }));
      },
    });
    const bookingService = createBookingService(createMockTxFactory(), {
      pricingService: dbPricingService,
    });
    const app = createApp({ pricingService: dbPricingService, bookingService });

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

  it('skips dbo.services query on GET /api/pricing/quote and reflects updated rates', async () => {
    servicesQueryCount = 0;
    const res1 = await fetch(`${baseUrl}/pricing/quote?fieldId=1&date=2026-12-22&hour=10&minutes=60`);
    assert.equal(res1.status, 200);
    assert.equal((await res1.json()).data.bill.total, 200000);
    assert.equal(servicesQueryCount, 0);

    currentRates = [240000, 290000, 340000, 290000, 340000, 440000];
    const res2 = await fetch(`${baseUrl}/pricing/quote?fieldId=1&date=2026-12-22&hour=10&minutes=60`);
    assert.equal(res2.status, 200);
    assert.equal((await res2.json()).data.bill.total, 240000);
    assert.equal(servicesQueryCount, 0);
  });

  it('ignores client-supplied price/name, returns 409 for inactive service, and 404 for missing service/field', async () => {
    servicesQueryCount = 0;
    currentServices[0].price = 15000;
    const okRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-22',
        hour: 10,
        minutes: 60,
        extras: [{ serviceId: 1, count: 2, price: 1, name: 'Fake' }],
      }),
    });
    assert.equal(okRes.status, 200);
    const okBody = await okRes.json();
    assert.equal(okBody.data.bill.total, 240000 + 30000);
    assert.equal(okBody.data.bill.deposit, Math.round(270000 * 0.3));
    assert.equal(servicesQueryCount, 1);

    const inactiveRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-22',
        hour: 10,
        minutes: 60,
        extras: [{ serviceId: 2, count: 1 }],
      }),
    });
    assert.equal(inactiveRes.status, 409);

    const missingServiceRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fieldId: 1,
        date: '2026-12-22',
        hour: 10,
        minutes: 60,
        extras: [{ serviceId: 999, count: 1 }],
      }),
    });
    assert.equal(missingServiceRes.status, 404);
  });

  it('returns 400 for invalid date, non-30-min step, duration < 60, or out-of-hours window', async () => {
    const cases = [
      'fieldId=1&date=2026-02-30&hour=10&minutes=60',
      'fieldId=1&date=2026-12-22&hour=10.25&minutes=60',
      'fieldId=1&date=2026-12-22&hour=10&minutes=30',
      'fieldId=1&date=2026-12-22&hour=5.5&minutes=60',
      'fieldId=1&date=2026-12-22&hour=21.5&minutes=60',
    ];
    for (const qs of cases) {
      const res = await fetch(`${baseUrl}/pricing/quote?${qs}`);
      assert.equal(res.status, 400, `Expected 400 for ${qs}`);
    }
  });
});
