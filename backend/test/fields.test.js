import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createFieldService } from '../src/services/field.service.js';
import { createPricingService } from '../src/services/pricing.service.js';
import { createBookingService } from '../src/services/booking.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';

function createFieldsMockDb() {
  const fields = [
    {
      id: 1,
      name: 'Sân 7 người - A1',
      type: '7v7',
      status: 'AVAILABLE',
      created_at: new Date(),
      updated_at: new Date(),
    },
    {
      id: 2,
      name: 'Sân 5 người - Test',
      type: '5v5',
      status: 'AVAILABLE',
      created_at: new Date(),
      updated_at: new Date(),
    },
  ];
  const fieldRates = [];

  const db = {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();

      if (norm.includes('LEFT JOIN dbo.booking_slots')) {
        assert.match(norm, /s\.booking_date = @p1/);
        const [date, type] = params;
        if (type) assert.match(norm, /WHERE f\.type = @p2/);
        const fixtures = [
          { slot_index: 0, booking_status: 'IN_USE' },
          { slot_index: 5, booking_status: 'PENDING_CONFIRMATION' },
          { slot_index: 6, booking_status: 'CONFIRMED' },
          { slot_index: 7, booking_status: 'TEMP_LOCKED', hold_expires_at: new Date('2026-12-28T08:01:00+07:00') },
          { slot_index: 8, booking_status: 'TEMP_LOCKED', hold_expires_at: new Date('2026-12-28T08:00:00+07:00') },
          { slot_index: 9, booking_status: 'EXPIRED' },
          { slot_index: 10, booking_status: 'CANCELLED' },
          { slot_index: 11, booking_status: 'PENDING_PAYMENT' },
        ];
        const rows = fields.filter(f => !type || f.type === type).flatMap(f => {
          if (date !== '2026-12-28' || f.id !== 1) return [{ ...f, slot_index: null }];
          return fixtures.map(slot => ({ ...f, ...slot, contact_phone: 'private', code: 'private' }));
        });
        return { rows };
      }

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC')) {
        return { rows: [...fields] };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE name = @p1 AND id <> @p2')) {
        return { rows: fields.filter((f) => f.name === params[0] && f.id !== params[1]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT TOP 1 id FROM bookings') || norm.includes('dbo.maintenance_windows')) {
        return { rows: [] };
      }

      if (norm.includes('FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1') ||
          norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]) };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT field_id, rate_index, price_per_hour FROM dbo.field_rates WHERE field_id = @p1')) {
        return {
          rows: fieldRates
            .filter((r) => r.field_id === params[0])
            .sort((a, b) => a.rate_index - b.rate_index),
        };
      }

      if (norm.startsWith('SELECT field_id, rate_index, price_per_hour FROM dbo.field_rates ORDER BY')) {
        return {
          rows: [...fieldRates].sort((a, b) => a.field_id - b.field_id || a.rate_index - b.rate_index),
        };
      }

      if (norm.startsWith('SELECT rate_index, price_per_hour FROM dbo.field_rates WHERE field_id = @p1')) {
        return {
          rows: fieldRates
            .filter((r) => r.field_id === params[0])
            .sort((a, b) => a.rate_index - b.rate_index),
        };
      }

      if (norm.startsWith('UPDATE dbo.field_rates SET price_per_hour = @p3')) {
        const [fieldId, rateIndex, pricePerHour] = params;
        const found = fieldRates.find((r) => r.field_id === fieldId && r.rate_index === rateIndex);
        if (found) {
          found.price_per_hour = pricePerHour;
        } else {
          fieldRates.push({ field_id: fieldId, rate_index: rateIndex, price_per_hour: pricePerHour });
        }
        return { rows: [] };
      }

      if (norm.startsWith('UPDATE fields SET name = @p2')) {
        const [id, name, type, status] = params;
        const item = fields.find((f) => f.id === id);
        if (!item) return { rows: [] };
        item.name = name;
        item.type = type;
        item.status = status;
        item.updated_at = new Date();
        return { rows: [item] };
      }

      throw new Error(`Unsupported SQL in fields mock: ${norm}`);
    },
  };

  const txFactory = async () => ({
    async begin() {},
    async commit() {},
    async rollback() {},
    release() {},
    query: db.query,
  });

  return { db, txFactory };
}

describe('Field listing, updates and access control', () => {
  let server;
  let baseUrl;
  let ownerToken;
  let customerToken;

  before(async () => {
    const { db, txFactory } = createFieldsMockDb();
    const fieldService = createFieldService(db, txFactory, () => Date.parse('2026-12-28T08:00:00+07:00'));
    const pricingService = createPricingService({
      getFieldRates: async (fieldId) => {
        const res = await db.query(
          'SELECT rate_index, price_per_hour FROM dbo.field_rates WHERE field_id = @p1 ORDER BY rate_index ASC',
          [fieldId]
        );
        if (res.rows.length === 6) return res.rows.map((r) => r.price_per_hour);
        const f = await db.query('SELECT id FROM fields WHERE id = @p1', [fieldId]);
        return f.rows.length ? [200000, 250000, 300000, 250000, 300000, 400000] : null;
      },
    });
    const bookingService = createBookingService(undefined, { pricingService });
    const app = createApp({ fieldService, pricingService, bookingService });

    ownerToken = jwt.sign({ sub: 1, email: 'owner@vnuasports.vn', role: 'OWNER' }, process.env.JWT_SECRET);
    customerToken = jwt.sign({ sub: 3, email: 'sv@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET);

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

  it('lists fields (200)', async () => {
    const res = await fetch(`${baseUrl}/fields`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.length, 2);
    assert.equal(body.data[0].name, 'Sân 7 người - A1');
  });

  it('returns a public 32-slot schedule with Vietnam time and no booking details', async () => {
    const url = `${baseUrl}/fields/schedule?date=2026-12-28`;
    const res = await fetch(url);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('cache-control'), 'no-store');
    const { data } = await res.json();
    assert.deepEqual([data.date, data.openHour, data.closeHour, data.hourStep], ['2026-12-28', 6, 22, 0.5]);
    assert.equal(data.fields.length, 2);
    const [a, b] = data.fields;
    assert.deepEqual(Object.keys(a).sort(), ['id', 'maintenance', 'name', 'players', 'slots']);
    assert.equal(a.players, 7);
    assert.equal(a.slots.length, 32);
    assert.equal(b.slots.length, 32);
    assert.deepEqual(a.slots[0], { hour: 6, timeRange: '06:00 – 06:30', state: 3, stateLabel: 'Đang sử dụng' });
    assert.equal(a.slots[31].timeRange, '21:30 – 22:00');
    assert.deepEqual(a.slots.slice(0, 7).map(s => s.state), [3, 4, 4, 4, 0, 1, 1]);
    assert.equal(b.slots[6].state, 0);
    assert.ok(!JSON.stringify(data).includes('private'));
    for (const token of [customerToken, ownerToken]) {
      const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
      assert.deepEqual((await response.json()).data, data);
    }
  });

  it('releases expired QR holds and cancelled slots, keeping valid holds and reserved time', async () => {
    const res = await fetch(`${baseUrl}/fields/schedule?date=2026-12-28&players=7`);
    const { fields } = (await res.json()).data;
    assert.equal(fields.length, 1);
    assert.deepEqual(fields[0].slots.slice(7, 12).map(s => s.state), [5, 0, 0, 0, 1]);
    assert.equal(fields[0].slots[7].stateLabel, 'Tạm giữ');
  });

  it('filters fields by size and date and updates maintenance without altering reservations', async () => {
    await patchField(1, { maintenance: true });
    try {
      const schedule = async query => (await (await fetch(`${baseUrl}/fields/schedule?${query}`)).json()).data.fields;
      const [field] = await schedule('date=2026-12-28&players=7');
      assert.equal(field.maintenance, true);
      assert.deepEqual(field.slots.slice(4, 9).map(s => s.state), [2, 1, 1, 5, 2]);
      const [tomorrow] = await schedule('date=2026-12-29&players=7');
      assert.ok(tomorrow.slots.every(s => s.state === 2));
      const [small] = await schedule('date=2026-12-29&players=5');
      assert.ok(small.slots.every(s => s.state === 0));
      assert.deepEqual(await schedule('date=2026-12-29&players=11'), []);
    } finally {
      await patchField(1, { maintenance: false });
    }
  });

  it('rejects missing, impossible or repeated dates and unsupported player counts', async () => {
    for (const query of ['', 'date=2026-02-29', 'date=28-12-2026', 'date=2026-12-28&date=2026-12-29',
      'date=2026-12-28&players=9', 'date=2026-12-28&players=5&players=7']) {
      const res = await fetch(`${baseUrl}/fields/schedule?${query}`);
      assert.equal(res.status, 400, query);
    }
  });

  it('does not expose POST /fields, even to OWNER', async () => {
    const res = await fetch(`${baseUrl}/fields`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ name: 'Sân mới', players: 5 }),
    });
    assert.equal(res.status, 404);
  });

  function patchField(id, payload, token = ownerToken) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    return fetch(`${baseUrl}/fields/${id}`, {
      method: 'PATCH',
      headers,
      body: JSON.stringify(payload),
    });
  }

  it('blocks unauthenticated users and CUSTOMER from updating fields', async () => {
    const payload = { name: 'Sân sửa' };
    assert.equal((await patchField(2, payload, null)).status, 401);
    assert.equal((await patchField(2, payload, customerToken)).status, 403);
  });

  it('validates changes and lets OWNER update an existing field', async () => {
    const invalid = await patchField(2, { players: 9 });
    assert.equal(invalid.status, 400);

    const duplicate = await patchField(2, { name: 'Sân 7 người - A1' });
    assert.equal(duplicate.status, 409);

    const updated = await patchField(2, { name: 'Sân 11 người - Test', players: 11 });
    assert.equal(updated.status, 200);
    const updatedBody = await updated.json();
    assert.equal(updatedBody.data.type, '11v11');

    const missing = await patchField(9999, { name: 'Không tồn tại' });
    assert.equal(missing.status, 404);
  });

  it('keeps the maintenance endpoint for existing fields', async () => {
    const res = await patchField('2/maintenance', { maintenance: true });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.maintenance, true);
  });

  it('validates RBAC and payload for PUT /fields/:id/rates and updates quote prices immediately', async () => {
    const validRates = [220000, 270000, 320000, 270000, 320000, 420000];
    const putRates = (id, rates, token = ownerToken) => {
      const headers = { 'Content-Type': 'application/json' };
      if (token) headers.Authorization = `Bearer ${token}`;
      return fetch(`${baseUrl}/fields/${id}/rates`, {
        method: 'PUT',
        headers,
        body: JSON.stringify({ rates }),
      });
    };

    assert.equal((await putRates(1, validRates, null)).status, 401);
    assert.equal((await putRates(1, validRates, customerToken)).status, 403);
    assert.equal((await putRates('abc', validRates)).status, 400);
    assert.equal((await putRates(9999, validRates)).status, 404);
    assert.equal((await putRates(1, [200000, 250000])).status, 422);
    assert.equal((await putRates(1, [200500, 250000, 300000, 250000, 300000, 400000])).status, 422);

    // Quote trước khi đổi giá (T2 10:00-11:00 = rateIndex 0 -> 200.000đ)
    const quoteBeforeRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fieldId: 1, date: '2026-12-21', hour: 10, minutes: 60 }),
    });
    assert.equal(quoteBeforeRes.status, 200);
    const quoteBefore = await quoteBeforeRes.json();
    assert.equal(quoteBefore.data.bill.total, 200000);

    // OWNER cập nhật bảng giá mới
    const updateRes = await putRates(1, validRates);
    assert.equal(updateRes.status, 200);
    const updateBody = await updateRes.json();
    assert.deepEqual(updateBody.data.rates, validRates);

    // GET /api/fields trả về đúng mảng rates mới
    const listRes = await fetch(`${baseUrl}/fields`);
    const listBody = await listRes.json();
    assert.deepEqual(listBody.data[0].rates, validRates);

    // Quote sau khi đổi giá phản ánh giá mới (220.000đ), snapshot trước đó không bị ảnh hưởng
    const quoteAfterRes = await fetch(`${baseUrl}/bookings/quote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fieldId: 1, date: '2026-12-21', hour: 10, minutes: 60 }),
    });
    assert.equal(quoteAfterRes.status, 200);
    const quoteAfter = await quoteAfterRes.json();
    assert.equal(quoteAfter.data.bill.total, 220000);
    assert.equal(quoteBefore.data.bill.total, 200000);
  });
});
