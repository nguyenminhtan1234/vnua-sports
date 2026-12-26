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

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC')) {
        return { rows: [...fields] };
      }

      if (norm.startsWith('SELECT id FROM fields WHERE name = @p1 AND id <> @p2')) {
        return { rows: fields.filter((f) => f.name === params[0] && f.id !== params[1]).map((f) => ({ id: f.id })) };
      }

      if (norm.startsWith('SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1')) {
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
    const fieldService = createFieldService(db, txFactory);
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
