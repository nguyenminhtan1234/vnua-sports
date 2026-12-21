import crypto from 'node:crypto';
import { getPool, query as execQuery, sql } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';

const HOLD_MINUTES = 10;

function generateBookingCode() {
  return `VNUA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeBookingInput(body = {}) {
  const fieldId = Number(body.fieldId);
  const bookingDate = String(body.bookingDate || body.date || '').trim();
  const paymentMethod = String(body.paymentMethod || 'QR_TRANSFER').trim();

  if (!Number.isInteger(fieldId) || fieldId <= 0) {
    throw new AppError(400, 'fieldId không hợp lệ');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
    throw new AppError(400, 'bookingDate phải có định dạng YYYY-MM-DD');
  }
  if (!['QR_TRANSFER', 'AT_FIELD'].includes(paymentMethod)) {
    throw new AppError(400, 'paymentMethod không hợp lệ');
  }

  let slotIndices = [];
  let startHour = 6;
  let minutes = 60;

  if (Array.isArray(body.timeSlotIds) && body.timeSlotIds.length > 0) {
    slotIndices = [...new Set(body.timeSlotIds.map(Number))];
    if (slotIndices.some((s) => !Number.isInteger(s) || s < 0)) {
      throw new AppError(400, 'timeSlotIds không hợp lệ');
    }
    startHour = 6 + slotIndices[0] * 0.5;
    minutes = slotIndices.length * 30;
  } else if (body.hour !== undefined && body.minutes !== undefined) {
    startHour = Number(body.hour);
    minutes = Number(body.minutes);
    if (
      Number.isNaN(startHour) ||
      startHour < 6 ||
      startHour > 21 ||
      !Number.isInteger(minutes) ||
      minutes < 60 ||
      minutes % 30 !== 0
    ) {
      throw new AppError(400, 'Khung giờ đặt sân không hợp lệ');
    }
    const startSlot = Math.round((startHour - 6) * 2);
    const slotCount = minutes / 30;
    slotIndices = Array.from({ length: slotCount }, (_, i) => startSlot + i);
  } else {
    throw new AppError(400, 'Thiếu thông tin khung giờ đặt sân');
  }

  return {
    fieldId,
    bookingDate,
    paymentMethod,
    slotIndices,
    startHour,
    minutes,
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

export function createBookingService(txFactory = createSqlServerTx) {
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

      return {
        id: booking.id,
        code: booking.code,
        fieldId: booking.field_id,
        bookingDate: booking.booking_date,
        startHour: booking.start_hour,
        minutes: booking.minutes,
        status: booking.status,
        paymentMethod: booking.payment_method,
        holdExpiresAt: booking.hold_expires_at,
        slotIndices: input.slotIndices,
      };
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
  };
}

export const bookingService = createBookingService();
