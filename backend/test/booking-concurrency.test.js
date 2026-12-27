import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import jwt from 'jsonwebtoken';
import { createApp } from '../src/app.js';
import { createBookingService } from '../src/services/booking.service.js';
import { createPricingService } from '../src/services/pricing.service.js';

process.env.JWT_SECRET = 'test_jwt_secret_vnua_sports';

function createConcurrentSqlServerTxFactory() {
  const fields = [{ id: 1, name: 'Sân 7 người - A1', status: 'AVAILABLE' }];
  const bookings = [];
  const bookingSlots = [];
  let nextBookingId = 1;
  let nextSlotId = 1;
  let txLock = Promise.resolve();

  return async function createTx() {
    let releaseLock;
    const prevLock = txLock;
    let acquired = false;

    return {
      async begin() {
        await prevLock;
        txLock = new Promise((r) => {
          releaseLock = r;
        });
        acquired = true;
      },
      async commit() {
        if (acquired && releaseLock) {
          acquired = false;
          releaseLock();
        }
      },
      async rollback() {
        if (acquired && releaseLock) {
          acquired = false;
          releaseLock();
        }
      },
      release() {
        if (acquired && releaseLock) {
          acquired = false;
          releaseLock();
        }
      },
      async query(sql, params = []) {
        const norm = sql.replace(/\s+/g, ' ').trim();

        if (norm.startsWith('SELECT id, name, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1') || norm.startsWith('SELECT id, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1')) {
          return { rows: fields.filter((f) => f.id === params[0]) };
        }

        if (norm.startsWith('SELECT bs.id, bs.slot_index, bs.status, b.id AS booking_id, b.hold_expires_at FROM booking_slots bs')) {
          const [fieldId, bookingDate, ...slotIndices] = params;
          const rows = bookingSlots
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
            });
          return { rows };
        }

        if (norm.startsWith("UPDATE bookings SET status = 'EXPIRED'")) {
          for (const b of bookings) {
            if (params.includes(b.id)) b.status = 'EXPIRED';
          }
          return { rows: [] };
        }

        if (norm.startsWith('DELETE FROM booking_slots WHERE booking_id IN')) {
          for (let i = bookingSlots.length - 1; i >= 0; i--) {
            if (params.includes(bookingSlots[i].booking_id)) {
              bookingSlots.splice(i, 1);
            }
          }
          return { rows: [] };
        }

        if (norm.startsWith('INSERT INTO dbo.booking_lines') || norm.startsWith('INSERT INTO dbo.booking_extras')) {
          return { rows: [] };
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
          const dup = bookingSlots.some(
            (s) =>
              s.field_id === fieldId &&
              s.booking_date === bookingDate &&
              s.slot_index === slotIndex
          );
          if (dup) {
            const err = new Error('Violation of UNIQUE KEY constraint');
            err.number = 2627;
            throw err;
          }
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

        throw new Error(`Unsupported T-SQL in mock: ${norm}`);
      },
    };
  };
}

describe('Booking Concurrency & Hold Lock (SQL Server)', () => {
  let server;
  let baseUrl;
  let token;

  before(async () => {
    const txFactory = createConcurrentSqlServerTxFactory();
    const bookingService = createBookingService(txFactory, {
      pricingService: createPricingService(), now: () => new Date('2026-12-19T15:00:00Z'),
    });
    const app = createApp({ bookingService });

    token = jwt.sign({ sub: 3, email: 'sv@vnua.edu.vn', role: 'CUSTOMER' }, process.env.JWT_SECRET, {
      expiresIn: '1h',
    });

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

  it('allows only 1 booking out of 10 concurrent requests for the same slot and returns 409 for the rest', async () => {
    const requests = Array.from({ length: 10 }, () =>
      fetch(`${baseUrl}/bookings`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fieldId: 1,
          bookingDate: '2026-12-20',
          timeSlotIds: [1, 2],
          contactName: 'Nguyễn Minh Anh',
          contactPhone: '0900000000',
          paymentMethod: 'QR_TRANSFER',
        }),
      })
    );

    const responses = await Promise.all(requests);
    const statuses = responses.map((r) => r.status);
    const createdCount = statuses.filter((s) => s === 201).length;
    const conflictCount = statuses.filter((s) => s === 409).length;

    assert.equal(createdCount, 1);
    assert.equal(conflictCount, 9);

    const winner = responses.find((r) => r.status === 201);
    const winnerBody = await winner.json();
    assert.equal(winnerBody.data.status, 'TEMP_LOCKED');
    assert.ok(winnerBody.data.holdExpiresAt);
  });
});
