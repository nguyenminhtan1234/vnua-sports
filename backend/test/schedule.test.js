import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { defaultRatesForType } from '../src/services/pricing.service.js';

describe('Legacy schedule reads the shared football calendar', () => {
  const field = { id: 9, name: 'C1', rates: defaultRatesForType('11v11') };
  let server, base;
  before(async () => {
    process.env.JWT_SECRET = 'test_legacy_schedule';
    const fieldService = {
      async listFields() { return [field]; },
      async getScheduleMatrix(date) {
        const slots = Array.from({ length: 32 }, (_, i) => ({ state: [0, 1, 5, 0, 2, 2, 3, 0][i] ?? 0 }));
        return { date, openHour: 6, closeHour: 22, fields: [{ ...field, slots }] };
      },
    };
    server = createApp({ fieldService }).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    base = 'http://127.0.0.1:' + server.address().port + '/api/schedule';
  });
  after(() => server.close());

  it('groups pairs without offering a partially occupied hour', async () => {
    const res = await fetch(base + '?date=2026-12-22');
    const { data } = await res.json();
    assert.equal(data.timeSlots.length, 16);
    assert.deepEqual(data.summary, { totalSlots: 16, booked: 2, available: 12, locked: 2 });
    assert.deepEqual(data.courts[0].slots.slice(0, 5).map(s => s.status),
      ['BOOKED', 'LOCKED', 'LOCKED', 'BOOKED', 'AVAILABLE']);
  });
  it('keeps court filters and real dynamic prices', async () => {
    const { data } = await (await fetch(base + '?date=2026-12-22&courtId=9')).json();
    assert.equal(data.courts[0].slots[3].price, 350000);
    assert.equal(data.courts[0].slots[12].price, 500000);
    assert.equal(data.courts[0].slots[12].isGoldenHour, true);
    for (const filter of ['sportType=BADMINTON', 'courtId=1']) {
      const result = await (await fetch(base + '?' + filter)).json();
      assert.deepEqual(result.data.courts, []);
    }
  });
  it('does not create bookings in memory', async () => {
    const token = jwt.sign({ sub: 1, role: 'OWNER' }, process.env.JWT_SECRET);
    for (const action of ['lock', 'book', 'cancel', 'unlock']) {
      const res = await fetch(base + '/slots/' + action,
        { method: 'POST', headers: { Authorization: 'Bearer ' + token } });
      assert.equal(res.status, 410);
    }
  });
  it('keeps authentication required on legacy operations', async () => {
    assert.equal((await fetch(base + '/slots/book', { method: 'POST' })).status, 401);
  });
});
