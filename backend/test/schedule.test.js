import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createScheduleService, SLOT_STATUS } from '../src/services/schedule.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';
process.env.JWT_EXPIRES_IN = '1h';

function signUserToken(id, role = 'CUSTOMER') {
  return jwt.sign({ sub: id, email: `user${id}@vnuasports.vn`, role }, process.env.JWT_SECRET, {
    expiresIn: '1h',
  });
}

describe('Schedule & Slot Status API', () => {
  let server;
  let baseUrl;
  let currentNowMs;

  before(async () => {
    currentNowMs = Date.parse('2026-12-22T08:00:00.000Z');
    const scheduleService = createScheduleService({
      now: () => currentNowMs,
    });
    const app = createApp({ scheduleService });

    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const { port } = server.address();
        baseUrl = `http://127.0.0.1:${port}/api`;
        resolve();
      });
    });
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
  });

  it('returns schedule grouped by court and time slots with AVAILABLE status', async () => {
    const res = await fetch(`${baseUrl}/schedule?date=2026-12-22`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.success, true);
    assert.equal(body.data.date, '2026-12-22');
    assert.equal(body.data.courts.length, 3);
    assert.equal(body.data.timeSlots.length, 16);
    assert.equal(body.data.summary.totalSlots, 48);
    assert.equal(body.data.summary.available, 48);
    assert.equal(body.data.summary.locked, 0);
    assert.equal(body.data.summary.booked, 0);

    const firstSlot = body.data.courts[0].slots[0];
    assert.equal(firstSlot.slotId, 'slot-06');
    assert.equal(firstSlot.status, SLOT_STATUS.AVAILABLE);
    assert.equal(firstSlot.lockExpiresAt, null);
    assert.equal(firstSlot.bookingId, null);
  });

  it('filters schedule by courtId and sportType', async () => {
    const res = await fetch(`${baseUrl}/schedule?date=2026-12-22&sportType=FOOTBALL`);
    const body = await res.json();

    assert.equal(res.status, 200);
    assert.equal(body.data.courts.length, 1);
    assert.equal(body.data.courts[0].sportType, 'FOOTBALL');
    assert.equal(body.data.summary.totalSlots, 16);
  });

  it('transitions slot AVAILABLE -> LOCKED -> BOOKED -> AVAILABLE and enforces conflicts', async () => {
    const user1Token = signUserToken(101);
    const user2Token = signUserToken(102);
    const target = { date: '2026-12-22', courtId: 1, slotId: 'slot-08' };

    // 1. Lock slot
    const lockRes = await fetch(`${baseUrl}/schedule/slots/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ ...target, ttlSeconds: 120 }),
    });
    const lockBody = await lockRes.json();
    assert.equal(lockRes.status, 200);
    assert.equal(lockBody.data.status, SLOT_STATUS.LOCKED);
    assert.ok(lockBody.data.lockExpiresAt);

    // Verify GET /schedule reflects LOCKED
    let schedRes = await fetch(`${baseUrl}/schedule?date=2026-12-22&courtId=1`);
    let schedBody = await schedRes.json();
    let slot = schedBody.data.courts[0].slots.find((s) => s.slotId === 'slot-08');
    assert.equal(slot.status, SLOT_STATUS.LOCKED);
    assert.equal(schedBody.data.summary.locked, 1);
    assert.equal(schedBody.data.summary.available, 15);

    // 2. Another user cannot lock or book the LOCKED slot
    const conflictLockRes = await fetch(`${baseUrl}/schedule/slots/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user2Token}`,
      },
      body: JSON.stringify(target),
    });
    assert.equal(conflictLockRes.status, 409);

    const conflictBookRes = await fetch(`${baseUrl}/schedule/slots/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user2Token}`,
      },
      body: JSON.stringify(target),
    });
    assert.equal(conflictBookRes.status, 409);

    // 3. User 1 confirms booking -> BOOKED
    const bookRes = await fetch(`${baseUrl}/schedule/slots/book`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify(target),
    });
    const bookBody = await bookRes.json();
    assert.equal(bookRes.status, 201);
    assert.equal(bookBody.data.status, SLOT_STATUS.BOOKED);
    assert.ok(bookBody.data.bookingId);

    // Verify GET /schedule reflects BOOKED
    schedRes = await fetch(`${baseUrl}/schedule?date=2026-12-22&courtId=1`);
    schedBody = await schedRes.json();
    slot = schedBody.data.courts[0].slots.find((s) => s.slotId === 'slot-08');
    assert.equal(slot.status, SLOT_STATUS.BOOKED);
    assert.equal(slot.bookingId, bookBody.data.bookingId);
    assert.equal(schedBody.data.summary.booked, 1);
    assert.equal(schedBody.data.summary.locked, 0);

    // 4. Cancel booking -> AVAILABLE
    const cancelRes = await fetch(`${baseUrl}/schedule/slots/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify(target),
    });
    const cancelBody = await cancelRes.json();
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelBody.data.status, SLOT_STATUS.AVAILABLE);

    // Verify GET /schedule reflects AVAILABLE again
    schedRes = await fetch(`${baseUrl}/schedule?date=2026-12-22&courtId=1`);
    schedBody = await schedRes.json();
    slot = schedBody.data.courts[0].slots.find((s) => s.slotId === 'slot-08');
    assert.equal(slot.status, SLOT_STATUS.AVAILABLE);
    assert.equal(schedBody.data.summary.booked, 0);
    assert.equal(schedBody.data.summary.available, 16);
  });

  it('automatically releases LOCKED slot when lock TTL expires', async () => {
    const user1Token = signUserToken(101);
    const target = { date: '2026-12-22', courtId: 2, slotId: 'slot-10' };

    const lockRes = await fetch(`${baseUrl}/schedule/slots/lock`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${user1Token}`,
      },
      body: JSON.stringify({ ...target, ttlSeconds: 60 }),
    });
    assert.equal(lockRes.status, 200);

    // Advance time past 60s
    currentNowMs += 61 * 1000;

    const schedRes = await fetch(`${baseUrl}/schedule?date=2026-12-22&courtId=2`);
    const schedBody = await schedRes.json();
    const slot = schedBody.data.courts[0].slots.find((s) => s.slotId === 'slot-10');
    assert.equal(slot.status, SLOT_STATUS.AVAILABLE);
    assert.equal(schedBody.data.summary.locked, 0);
  });
});
