import test from 'node:test';
import assert from 'node:assert/strict';

import { BOOKING_STATUS, DEFAULT_CANCEL_REASON, buildSlotKey } from '../src/constants.js';
import { releaseExpiredHolds } from '../src/releaseExpiredHolds.js';
import { MemoryBookingStore } from '../src/stores/memoryStore.js';
import { PostgresBookingStore } from '../src/stores/postgresStore.js';

const silentLogger = { info() {}, error() {} };

test('Hủy đơn TEMP_LOCKED quá hạn và mở lại đúng các slot để người khác đặt lại', async () => {
  const store = new MemoryBookingStore();
  const baseTime = new Date('2026-12-20T10:00:00.000Z');
  const expiredAt = new Date('2026-12-20T10:10:00.000Z');
  const afterExpiry = new Date('2026-12-20T10:10:01.000Z');

  // Khách A đặt tạm khóa 90 phút (3 slot: 17:00, 17:30, 18:00)
  store.createBooking({
    code: 'VNUA-2001',
    fieldId: 1,
    bookingDate: '2026-12-20',
    hourSlots: [17, 17.5, 18],
    status: BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt: expiredAt,
  });

  // Trước khi cron chạy, cả 3 slot đang bị khóa; khách B đặt trùng phải bị 409 Conflict
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 17), false);
  assert.throws(
    () =>
      store.createBooking({
        code: 'VNUA-2002',
        fieldId: 1,
        bookingDate: '2026-12-20',
        hourSlots: [17.5, 18],
        status: BOOKING_STATUS.TEMP_LOCKED,
        holdExpiresAt: new Date(baseTime.getTime() + 20 * 60_000),
      }),
    (err) => err.statusCode === 409 && err.code === 'BOOKING_CONFLICT'
  );

  // Chạy worker sau thời điểm hết hạn
  const result = await releaseExpiredHolds({
    store,
    now: afterExpiry,
    logger: silentLogger,
  });

  assert.equal(result.expiredCount, 1);
  assert.deepEqual(result.expiredCodes, ['VNUA-2001']);
  assert.deepEqual(result.releasedSlotKeys, [
    buildSlotKey(1, '2026-12-20', 17),
    buildSlotKey(1, '2026-12-20', 17.5),
    buildSlotKey(1, '2026-12-20', 18),
  ]);

  const expiredBooking = store.getBookingByCode('VNUA-2001');
  assert.equal(expiredBooking.status, BOOKING_STATUS.EXPIRED);
  assert.equal(expiredBooking.cancelReason, DEFAULT_CANCEL_REASON);

  // Xác nhận cả 3 slot đã được mở lại và khách B đặt lại thành công
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 17), true);
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 17.5), true);
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 18), true);

  const rebooked = store.createBooking({
    code: 'VNUA-2003',
    fieldId: 1,
    bookingDate: '2026-12-20',
    hourSlots: [17, 17.5, 18],
    status: BOOKING_STATUS.CONFIRMED,
  });
  assert.equal(rebooked.code, 'VNUA-2003');
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 17.5), false);

  // Idempotent: chạy worker lần 2 không xử lý lại đơn đã EXPIRED
  const secondRun = await releaseExpiredHolds({ store, now: afterExpiry, logger: silentLogger });
  assert.equal(secondRun.expiredCount, 0);
});

test('Không giải phóng đơn TEMP_LOCKED chưa hết hạn và các trạng thái hợp lệ khác', async () => {
  const store = new MemoryBookingStore();
  const now = new Date('2026-12-20T10:10:00.000Z');
  const pastTime = new Date('2026-12-20T09:50:00.000Z');
  const futureTime = new Date('2026-12-20T10:15:00.000Z');

  // TEMP_LOCKED đúng bằng mốc now hoặc ở tương lai -> chưa hết hạn
  store.createBooking({
    code: 'VNUA-VALID-HOLD-EXACT',
    fieldId: 1,
    bookingDate: '2026-12-20',
    hourSlots: [6, 6.5],
    status: BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt: now,
  });
  store.createBooking({
    code: 'VNUA-VALID-HOLD-FUTURE',
    fieldId: 1,
    bookingDate: '2026-12-20',
    hourSlots: [7, 7.5],
    status: BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt: futureTime,
  });

  // Các trạng thái hợp lệ khác (kể cả holdExpiresAt bị sót giá trị cũ) -> tuyệt đối không đụng
  const protectedStatuses = [
    { code: 'VNUA-CASH', status: BOOKING_STATUS.PENDING_CONFIRMATION, hourSlots: [8, 8.5] },
    { code: 'VNUA-CONFIRMED', status: BOOKING_STATUS.CONFIRMED, hourSlots: [9, 9.5] },
    { code: 'VNUA-IN-USE', status: BOOKING_STATUS.IN_USE, hourSlots: [10, 10.5] },
    { code: 'VNUA-PAY', status: BOOKING_STATUS.PENDING_PAYMENT, hourSlots: [11, 11.5] },
    { code: 'VNUA-DONE', status: BOOKING_STATUS.COMPLETED, hourSlots: [12, 12.5] },
  ];

  for (const item of protectedStatuses) {
    store.createBooking({
      code: item.code,
      fieldId: 1,
      bookingDate: '2026-12-20',
      hourSlots: item.hourSlots,
      status: item.status,
      holdExpiresAt: pastTime,
    });
  }

  // Chỉ có 1 đơn thực sự TEMP_LOCKED và quá hạn
  store.createBooking({
    code: 'VNUA-EXPIRED-ONLY',
    fieldId: 1,
    bookingDate: '2026-12-20',
    hourSlots: [13, 13.5],
    status: BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt: pastTime,
  });

  const result = await releaseExpiredHolds({ store, now, logger: silentLogger });

  assert.equal(result.expiredCount, 1);
  assert.deepEqual(result.expiredCodes, ['VNUA-EXPIRED-ONLY']);

  assert.equal(store.getBookingByCode('VNUA-VALID-HOLD-EXACT').status, BOOKING_STATUS.TEMP_LOCKED);
  assert.equal(store.getBookingByCode('VNUA-VALID-HOLD-FUTURE').status, BOOKING_STATUS.TEMP_LOCKED);
  for (const item of protectedStatuses) {
    assert.equal(store.getBookingByCode(item.code).status, item.status);
    assert.equal(store.isSlotAvailable(1, '2026-12-20', item.hourSlots[0]), false);
  }
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 13), true);
  assert.equal(store.isSlotAvailable(1, '2026-12-20', 13.5), true);
});

test('An toàn trước race condition khi khách thanh toán QR ngay trước lúc worker cập nhật', async () => {
  const store = new MemoryBookingStore();
  const expiredAt = new Date('2026-12-20T10:10:00.000Z');
  const now = new Date('2026-12-20T10:10:05.000Z');

  store.createBooking({
    code: 'VNUA-RACE-1',
    fieldId: 2,
    bookingDate: '2026-12-20',
    hourSlots: [19, 19.5],
    status: BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt: expiredAt,
  });

  // Giả lập callback QR xác nhận đơn ngay giữa lúc quét và cập nhật nguyên tử
  const result = await store.releaseExpiredTempLocked(now, DEFAULT_CANCEL_REASON, {
    beforeAtomicUpdate: async () => {
      store.confirmBookingByCode('VNUA-RACE-1');
    },
  });

  assert.equal(result.expiredCount, 0);
  assert.deepEqual(result.releasedSlotKeys, []);
  assert.equal(store.getBookingByCode('VNUA-RACE-1').status, BOOKING_STATUS.CONFIRMED);
  assert.equal(store.isSlotAvailable(2, '2026-12-20', 19), false);
  assert.equal(store.isSlotAvailable(2, '2026-12-20', 19.5), false);
});

test('PostgresBookingStore thực thi transaction nguyên tử và ROLLBACK khi lỗi SQL', async () => {
  const queries = [];
  let released = false;
  const fakePool = {
    async connect() {
      return {
        async query(sql, params) {
          queries.push({ sql: sql.trim(), params });
          if (sql.includes('WITH expired AS')) {
            return {
              rows: [
                {
                  expired_codes: ['VNUA-3001'],
                  released_slot_keys: ['1_2026-12-20_18', '1_2026-12-20_18.5'],
                },
              ],
            };
          }
          return { rows: [] };
        },
        release() {
          released = true;
        },
      };
    },
  };

  const pgStore = new PostgresBookingStore(fakePool);
  const cutoff = new Date('2026-12-20T10:15:00.000Z');
  const res = await releaseExpiredHolds({ store: pgStore, now: cutoff, logger: silentLogger });

  assert.equal(released, true);
  assert.equal(queries[0].sql, 'BEGIN');
  assert.match(queries[1].sql, /WHERE status = \$3\s+AND hold_expires_at IS NOT NULL\s+AND hold_expires_at < \$4/);
  assert.deepEqual(queries[1].params, [
    BOOKING_STATUS.EXPIRED,
    DEFAULT_CANCEL_REASON,
    BOOKING_STATUS.TEMP_LOCKED,
    cutoff.toISOString(),
  ]);
  assert.equal(queries[2].sql, 'COMMIT');
  assert.equal(res.expiredCount, 1);
  assert.deepEqual(res.expiredCodes, ['VNUA-3001']);
  assert.equal(res.releasedSlotKeys.length, 2);

  // Kiểm tra ROLLBACK khi câu query lỗi
  const rollbackQueries = [];
  const failingPool = {
    async connect() {
      return {
        async query(sql) {
          rollbackQueries.push(sql.trim());
          if (sql.includes('WITH expired AS')) {
            throw new Error('db connection lost');
          }
          return { rows: [] };
        },
        release() {},
      };
    },
  };

  const failingStore = new PostgresBookingStore(failingPool);
  await assert.rejects(() => releaseExpiredHolds({ store: failingStore, now: cutoff, logger: silentLogger }), {
    message: 'db connection lost',
  });
  assert.deepEqual(rollbackQueries.slice(0, 1), ['BEGIN']);
  assert.equal(rollbackQueries.at(-1), 'ROLLBACK');
});
