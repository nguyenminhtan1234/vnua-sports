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

  // Cọc sát đầu ngày 20 và thu nốt sát cuối ngày 21 (UTC+7).
  const payments = [
    { booking: 1, time: '2026-12-19T17:00:00.000Z', kind: 'deposits', amount: 30000 },
    { booking: 1, time: '2026-12-21T16:59:59.999Z', kind: 'balances', amount: 70000 },
    { booking: 3, time: '2026-12-20T06:00:00.000Z', kind: 'deposits', amount: 50000 },
    { booking: 3, time: '2026-12-21T17:00:00.000Z', kind: 'refunds', amount: 50000 },
  ];

  return {
    async query(sql, params = []) {
      const norm = sql.replace(/\s+/g, ' ').trim();
      if (norm.startsWith('SELECT id, name, type, status, created_at FROM fields WHERE id = @p1')) {
        return { rows: fields.filter((f) => f.id === params[0]) };
      }
      if (norm.startsWith('SELECT id, name, type, status, created_at FROM fields ORDER BY id ASC')) {
        return { rows: fields };
      }
      if (norm.startsWith('SELECT id, field_id, booking_date, start_hour, minutes,')) {
        const [from, to, fieldId] = params;
        const rows = bookings.filter((b) => {
          const inDate = b.booking_date >= from && b.booking_date <= to;
          const inField = fieldId ? b.field_id === fieldId : true;
          return inDate && inField;
        });
        return { rows };
      }
      if (norm.includes('FROM dbo.maintenance_windows')) return { rows: [] };
      if (norm.includes('FROM dbo.payments p')) {
        assert.match(norm, /p.status = 'SUCCESS'/);
        assert.match(norm, /p.occurred_at >= @p1 AND p.occurred_at < @p2/);
        const [start, end, fieldId] = params;
        if (fieldId) assert.match(norm, /b.field_id = @p3/);
        const totals = new Map();
        for (const payment of payments) {
          const time = new Date(payment.time);
          const id = bookings.find(b => b.id === payment.booking).field_id;
          if (time < start || time >= end || (fieldId && id !== fieldId)) continue;
          const row = totals.get(id) ?? { field_id: id, deposits: 0, balances: 0, refunds: 0 };
          row[payment.kind] += payment.amount;
          totals.set(id, row);
        }
        return { rows: [...totals.values()] };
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
    assert.equal(body.data.summary.collectedRevenue, 100000);
    assert.equal(body.data.summary.projectedRevenue, body.data.byField[0].projectedRevenue);
    assert.ok(body.data.summary.totalRevenue > 0);
    assert.ok(body.data.byField[0].revenue > 0);
  });

  it('counts successful payments by Vietnam date independently of play date and cancellation', async () => {
    const service = createStatsService({ db: createStatsMockDb() });
    const report = (from, to, fieldId) => service.getStats({ role: 'OWNER', from, to, fieldId });
    const { summary, byField } = await report('2026-12-20', '2026-12-21');
    assert.equal(summary.deposits, 80000);
    assert.equal(summary.balances, 70000);
    assert.equal(summary.refunds, 0);
    assert.equal(summary.collectedRevenue, 150000);
    assert.deepEqual(byField.map(f => f.collectedRevenue), [100000, 50000]);
    assert.equal(byField[1].projectedRevenue, 0);
    const refund = await report('2026-12-22', '2026-12-22', 2);
    assert.equal(refund.summary.totalBookings, 0);
    assert.equal(refund.summary.collectedRevenue, -50000);
    assert.equal(refund.byField[0].refunds, 50000);
    const month = await report('2026-12-01', '2026-12-31');
    assert.equal(month.summary.collectedRevenue, 100000);
    assert.equal((await report('2026-12-01', '2026-12-31', 2)).summary.collectedRevenue, 0);
  });

  it('uses stored totals and paid amounts for the play period, without adding receipts twice', async () => {
    const db = createStatsMockDb();
    const original = db.query;
    db.query = async (sql, params) => {
      if (!sql.includes('FROM bookings')) return original(sql, params);
      return { rows: [
        { field_id: 1, status: 'CONFIRMED', total: '480000', paid: '144000' },
        { field_id: 1, status: 'PENDING_CONFIRMATION', total: '200000', paid: 0 },
        { field_id: 1, status: 'PENDING_PAYMENT', total: '300000', paid: '90000' },
        { field_id: 1, status: 'COMPLETED', total: '100000', paid: '100000' },
        ...['EXPIRED', 'CANCELLED', 'TEMP_LOCKED'].map(status => ({ field_id: 1, status, total: 99999 })),
      ] };
    };
    const { summary, byField } = await createStatsService({ db }).getStats({
      role: 'OWNER', from: '2026-12-28', to: '2026-12-28', fieldId: 1,
    });
    assert.equal(summary.pendingBookings, 1);
    assert.equal(summary.confirmedBookings, 3);
    assert.equal(summary.totalSlotsBooked, 6);
    assert.equal(summary.projectedRevenue, 1080000);
    assert.equal(summary.totalRevenue, summary.projectedRevenue);
    assert.equal(byField[0].revenue, byField[0].projectedRevenue);
    assert.equal(summary.outstandingAmount, 746000);
    assert.equal(summary.collectedRevenue, 0);
  });

  it('subtracts only unavailable opening slots, merging overlaps and preserving reservations', async () => {
    const db = createStatsMockDb();
    const original = db.query;
    const windows = [
      { field_id: 1, starts_at: '2026-12-20T02:00:00+07:00', ends_at: '2026-12-20T09:20:00+07:00' },
      { field_id: 1, starts_at: '2026-12-20T08:00:00+07:00', ends_at: '2026-12-20T10:00:00+07:00' },
      { field_id: 1, starts_at: '2026-12-20T17:00:00+07:00', ends_at: '2026-12-20T18:00:00+07:00' },
      { field_id: 2, starts_at: '2026-12-19T21:30:00+07:00', ends_at: null },
    ];
    db.query = async (sql, args) => sql.includes('FROM dbo.maintenance_windows')
      ? { rows: windows } : original(sql, args);
    const { summary, byField } = await createStatsService({ db }).getStats({
      role: 'OWNER', from: '2026-12-20', to: '2026-12-20',
    });
    assert.deepEqual(byField.map(f => f.capacitySlots), [24, 0]);
    assert.equal(summary.maintenanceSlots, 40);
    assert.equal(summary.totalCapacitySlots, 24);
    assert.equal(summary.occupancyRate, 8.3);
  });

  it('prorates activation in Vietnam time and does not subtract maintenance twice', async () => {
    const db = createStatsMockDb();
    const original = db.query;
    db.query = async (sql, args) => {
      if (sql.includes('FROM fields')) return { rows: [
        { id: 1, name: 'A1', created_at: new Date('2026-12-25T04:37:00Z') },
        { id: 2, name: 'B1', created_at: new Date('2026-12-27T11:33:00Z') },
        { id: 3, name: 'C1', created_at: new Date('2026-12-27T11:33:00Z') },
      ] };
      if (sql.includes('maintenance_windows')) return { rows: [
        { field_id: 2, starts_at: '2026-12-25T08:00:00+07:00', ends_at: '2026-12-27T19:30:00+07:00' },
      ] };
      return original(sql, args);
    };
    const service = createStatsService({ db });
    const report = (from, to = from) => service.getStats({ role: 'OWNER', from, to });
    assert.equal((await report('2026-12-24')).summary.totalCapacitySlots, 0);
    assert.equal((await report('2026-12-26')).summary.totalCapacitySlots, 32);
    const opening = await report('2026-12-27');
    assert.deepEqual(opening.byField.map(f => f.capacitySlots), [32, 5, 6]);
    assert.equal(opening.summary.maintenanceSlots, 1);
    assert.equal((await report('2026-12-26', '2026-12-28')).summary.totalCapacitySlots, 171);
  });

  it('rejects nonexistent calendar dates', async () => {
    await assert.rejects(createStatsService().getStats({
      role: 'OWNER', from: '2026-02-29', to: '2026-03-01',
    }), { statusCode: 400 });
  });

  it('returns 400 when from > to', async () => {
    const res = await fetch(`${baseUrl}/owner/stats?from=2026-12-25&to=2026-12-20`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(res.status, 400);
  });
});
