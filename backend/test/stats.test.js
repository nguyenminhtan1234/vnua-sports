import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createStatsService } from '../src/services/stats.service.js';
import { createPricingService } from '../src/services/pricing.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';

function createStatsMockDb() {
  const fields = [
    { id: 1, name: 'Sân 7 người - A1', type: '7v7', status: 'AVAILABLE' },
    { id: 2, name: 'Sân 5 người - B1', type: '5v5', status: 'AVAILABLE' },
  ];
  const bookings = [
    { id: 1, field_id: 1, booking_date: '2026-12-20', start_hour: 17, minutes: 60, status: 'CONFIRMED' },
    { id: 2, field_id: 1, booking_date: '2026-12-21', start_hour: 18, minutes: 90, status: 'TEMP_LOCKED' },
    { id: 3, field_id: 2, booking_date: '2026-12-21', start_hour: 19, minutes: 60, status: 'CANCELLED' },
  ];

  return {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm.startsWith('SELECT id, name, type, status FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]) };
      }
      if (norm.startsWith('SELECT id, name, type, status FROM fields ORDER BY id ASC')) {
        return { rows: fields };
      }
      if (norm.startsWith('SELECT id, field_id, booking_date, start_hour, minutes, status FROM bookings')) {
        const [from, to, fieldId] = params;
        const rows = bookings.filter((b) => {
          const inDate = b.booking_date >= from && b.booking_date <= to;
          const inField = fieldId ? b.field_id === fieldId : true;
          return inDate && inField;
        });
        return { rows };
      }
      throw new Error(`Unsupported SQL in stats mock: ${norm}`);
    },
  };
}

describe('Owner Stats API & RBAC', () => {
  let server;
  let baseUrl;
  let ownerToken;
  let customerToken;

  before(async () => {
    const statsService = createStatsService({ db: createStatsMockDb(), pricingService: createPricingService() });
    const app = createApp({ statsService });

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

  it('rejects unauthenticated (401) and CUSTOMER (403)', async () => {
    const noAuth = await fetch(`${baseUrl}/owner/stats`);
    assert.equal(noAuth.status, 401);

    const custRes = await fetch(`${baseUrl}/owner/stats`, {
      headers: { Authorization: `Bearer ${customerToken}` },
    });
    assert.equal(custRes.status, 403);
  });

  it('allows OWNER to view overall stats including revenue', async () => {
    const res = await fetch(`${baseUrl}/owner/stats?from=2026-12-20&to=2026-12-21`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.summary.totalBookings, 3);
    assert.equal(body.data.role, 'OWNER');
    assert.equal(body.data.byField.length, 2);
    assert.ok(body.data.summary.totalRevenue > 0);
    assert.equal(body.data.summary.totalRevenue, body.data.byField[0].revenue);
  });

  it('allows OWNER to view full stats including revenue and filters by fieldId', async () => {
    const res = await fetch(`${baseUrl}/owner/stats?from=2026-12-20&to=2026-12-21&fieldId=1`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.data.byField.length, 1);
    assert.equal(body.data.summary.totalBookings, 2);
    assert.ok(body.data.summary.totalRevenue > 0);
    assert.ok(body.data.byField[0].revenue > 0);
  });

  it('returns 400 when from > to', async () => {
    const res = await fetch(`${baseUrl}/owner/stats?from=2026-12-25&to=2026-12-20`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(res.status, 400);
  });
});
