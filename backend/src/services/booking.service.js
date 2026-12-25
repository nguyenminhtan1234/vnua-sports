import crypto from 'node:crypto';
import { getPool, query as execQuery, sql } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import {
  normalizeSlotWindow,
  parsePlayDate,
  pricingService as defaultPricingService,
} from './pricing.service.js';

const HOLD_MINUTES = 10;

function generateBookingCode() {
  return `VNUA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function deepClone(value) {
  return JSON.parse(JSON.stringify(value));
}

function normalizeBookingInput(body = {}) {
  const fieldId = Number(body.fieldId);
  const bookingDate = parsePlayDate(body.bookingDate || body.date).date;
  const paymentMethod = String(body.paymentMethod || 'QR_TRANSFER').trim();

  if (!Number.isInteger(fieldId) || fieldId <= 0) {
    throw new AppError(400, 'fieldId không hợp lệ');
  }
  if (!['QR_TRANSFER', 'AT_FIELD'].includes(paymentMethod)) {
    throw new AppError(400, 'paymentMethod không hợp lệ');
  }

  // Cho phép timeSlotIds ngắn (1 ô 30 phút) để tương thích test concurrency cũ;
  // với hour/minutes luôn bắt buộc tối thiểu 60 phút.
  const allowShortSlot = Array.isArray(body.timeSlotIds) && body.timeSlotIds.length > 0;
  const windowInfo = normalizeSlotWindow(
    {
      hour: body.hour,
      minutes: body.minutes,
      timeSlotIds: body.timeSlotIds,
    },
    { allowShortSlot }
  );

  // Chủ đích BỎ QUA mọi total/deposit/bill/price/paid client gửi lên.
  return {
    fieldId,
    bookingDate,
    paymentMethod,
    slotIndices: windowInfo.slotIndices,
    startHour: windowInfo.startHour,
    minutes: windowInfo.minutes,
    extras: Array.isArray(body.extras) ? body.extras : [],
    allowShortSlot,
  };
}

/**
 * Adapter transaction mặc định cho SQL Server (`mssql`).
 */
async function createSqlServerTx() {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  return {
    async begin() {
      await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    },
    async query(text, params = []) {
      return execQuery(text, params, tx);
    },
    async commit() {
      await tx.commit();
    },
    async rollback() {
      await tx.rollback();
    },
    release() {},
  };
}

export function createBookingService(
  txFactory = createSqlServerTx,
  { pricingService = defaultPricingService } = {}
) {
  // Lưu snapshot bất biến của hóa đơn theo mã đơn để khi chủ sân đổi bảng giá, đơn cũ vẫn giữ nguyên.
  const snapshotsByCode = new Map();

  async function quoteBooking(rawBody = {}) {
    return pricingService.quote({
      fieldId: rawBody.fieldId,
      date: rawBody.date || rawBody.bookingDate,
      hour: rawBody.hour,
      minutes: rawBody.minutes,
      timeSlotIds: rawBody.timeSlotIds,
      extras: rawBody.extras,
    });
  }

  async function getBookingByCode(code, requester) {
    const normalizedCode = String(code || '').trim().toUpperCase();
    const snapshot = snapshotsByCode.get(normalizedCode);

    if (!snapshot) {
      throw new AppError(404, 'Không tìm thấy đơn đặt sân');
    }

    const isCustomerBooking = requester?.role === 'CUSTOMER' && snapshot.userId === requester.id;
    if (requester?.role !== 'OWNER' && !isCustomerBooking) {
      throw new AppError(403, 'Bạn không có quyền xem đơn đặt sân này');
    }

    return deepClone(snapshot);
  }

  async function createBooking(userId, rawBody) {
    const input = normalizeBookingInput(rawBody);
    const tx = await txFactory();

    try {
      await tx.begin();

      // Khóa dòng sân trong transaction SQL Server bằng WITH (UPDLOCK, ROWLOCK)
      const fieldRes = await tx.query(
        'SELECT id, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1',
        [input.fieldId]
      );

      if (fieldRes.rows.length === 0) {
        throw new AppError(404, 'Không tìm thấy sân bóng');
      }
      if (fieldRes.rows[0].status === 'MAINTENANCE') {
        throw new AppError(409, 'Sân đang bảo trì, không thể đặt');
      }

      // Tính giá hoàn toàn ở Backend trong cùng transaction (bỏ qua giá từ client).
      const quote = await pricingService.quote({
        fieldId: input.fieldId,
        date: input.bookingDate,
        hour: input.startHour,
        minutes: input.minutes,
        extras: input.extras,
        allowShortSlot: input.allowShortSlot,
        executor: tx,
      });
      const billSnapshot = deepClone(quote.bill);

      // Xây dựng danh sách tham số IN (@p3, @p4, ...) cho T-SQL
      const slotPlaceholders = input.slotIndices.map((_, i) => `@p${i + 3}`).join(', ');
      const existingSlotsRes = await tx.query(
        `SELECT bs.id, bs.slot_index, bs.status, b.id AS booking_id, b.hold_expires_at
         FROM booking_slots bs WITH (UPDLOCK, ROWLOCK)
         JOIN bookings b WITH (UPDLOCK, ROWLOCK) ON b.id = bs.booking_id
         WHERE bs.field_id = @p1
           AND bs.booking_date = @p2
           AND bs.slot_index IN (${slotPlaceholders})`,
        [input.fieldId, input.bookingDate, ...input.slotIndices]
      );

      const now = new Date();
      const expiredBookingIds = [];

      for (const row of existingSlotsRes.rows) {
        const isExpiredTempLock =
          row.status === 'TEMP_LOCKED' &&
          row.hold_expires_at &&
          new Date(row.hold_expires_at) <= now;

        if (isExpiredTempLock) {
          expiredBookingIds.push(row.booking_id);
        } else {
          throw new AppError(409, 'Khung giờ đã có người đặt hoặc đang được giữ tạm thời');
        }
      }

      if (expiredBookingIds.length > 0) {
        const uniqueExpiredIds = [...new Set(expiredBookingIds)];
        const expPlaceholders = uniqueExpiredIds.map((_, i) => `@p${i + 1}`).join(', ');
        await tx.query(
          `UPDATE bookings SET status = 'EXPIRED', updated_at = GETDATE() WHERE id IN (${expPlaceholders})`,
          uniqueExpiredIds
        );
        await tx.query(
          `DELETE FROM booking_slots WHERE booking_id IN (${expPlaceholders})`,
          uniqueExpiredIds
        );
      }

      const isQr = input.paymentMethod === 'QR_TRANSFER';
      const bookingStatus = isQr ? 'TEMP_LOCKED' : 'PENDING_CONFIRMATION';
      const slotStatus = isQr ? 'TEMP_LOCKED' : 'BOOKED';
      const holdExpiresAt = isQr ? new Date(now.getTime() + HOLD_MINUTES * 60 * 1000) : null;
      const code = generateBookingCode();

      const bookingRes = await tx.query(
        `INSERT INTO bookings (code, user_id, field_id, booking_date, start_hour, minutes, status, payment_method, hold_expires_at, created_at, updated_at)
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id, INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes, INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at, INSERTED.created_at
         VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, GETDATE(), GETDATE())`,
        [
          code,
          userId,
          input.fieldId,
          input.bookingDate,
          input.startHour,
          input.minutes,
          bookingStatus,
          input.paymentMethod,
          holdExpiresAt,
        ]
      );

      const booking = bookingRes.rows[0];

      for (const slotIndex of input.slotIndices) {
        const activeSlotKey = `${input.fieldId}:${input.bookingDate}:${slotIndex}`;
        await tx.query(
          `INSERT INTO booking_slots (booking_id, field_id, booking_date, slot_index, status, active_slot_key)
           VALUES (@p1, @p2, @p3, @p4, @p5, @p6)`,
          [booking.id, input.fieldId, input.bookingDate, slotIndex, slotStatus, activeSlotKey]
        );
      }

      await tx.commit();

      const responseBooking = {
        id: booking.id,
        code: booking.code,
        userId: booking.user_id ?? userId,
        fieldId: booking.field_id,
        bookingDate: booking.booking_date,
        startHour: booking.start_hour,
        minutes: booking.minutes,
        status: booking.status,
        paymentMethod: booking.payment_method,
        holdExpiresAt: booking.hold_expires_at,
        slotIndices: input.slotIndices,
        total: billSnapshot.total,
        deposit: billSnapshot.deposit,
        remaining: billSnapshot.remaining,
        bill: billSnapshot,
      };

      snapshotsByCode.set(String(booking.code).toUpperCase(), deepClone(responseBooking));

      return responseBooking;
    } catch (err) {
      await tx.rollback().catch(() => {});
      if (err?.number === 2627 || err?.number === 2601 || err?.code === '23505') {
        throw new AppError(409, 'Khung giờ đã có người đặt hoặc đang được giữ tạm thời');
      }
      throw err;
    } finally {
      tx.release?.();
    }
  }

  return {
    createBooking,
    quoteBooking,
    getBookingByCode,
  };
}

export const bookingService = createBookingService();
