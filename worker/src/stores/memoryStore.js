import { BOOKING_STATUS, buildSlotKey } from '../constants.js';

/**
 * In-memory transactional store mô phỏng đúng schema & ràng buộc UNIQUE `active_slot_key`
 * của SQL Server 2022 (`bookings` + `booking_slots`) dùng cho unit/integration tests.
 */
export class MemoryBookingStore {
  constructor() {
    this.nextBookingId = 1;
    this.nextSlotId = 1;
    this.bookings = new Map();
    this.slots = [];
  }

  /**
   * Đặt trước danh sách slot 30 phút. Ném lỗi `ConflictError` (statusCode=409)
   * nếu bất kỳ slot nào đang bị giữ bởi một `activeSlotKey` chưa giải phóng.
   */
  createBooking({
    code,
    fieldId,
    bookingDate,
    hourSlots,
    status = BOOKING_STATUS.TEMP_LOCKED,
    holdExpiresAt = null,
  }) {
    const activeKeys = new Set(
      this.slots.filter((s) => s.activeSlotKey !== null).map((s) => s.activeSlotKey)
    );

    const candidateKeys = hourSlots.map((hourSlot) => ({
      hourSlot,
      key: buildSlotKey(fieldId, bookingDate, hourSlot),
    }));

    for (const { key } of candidateKeys) {
      if (activeKeys.has(key)) {
        const err = new Error(`Slot ${key} đã có người đặt hoặc đang được giữ chỗ`);
        err.statusCode = 409;
        err.code = 'BOOKING_CONFLICT';
        throw err;
      }
    }

    const id = this.nextBookingId++;
    const booking = {
      id,
      code,
      fieldId,
      bookingDate,
      status,
      holdExpiresAt: holdExpiresAt ? new Date(holdExpiresAt) : null,
      cancelReason: null,
    };
    this.bookings.set(id, booking);

    for (const { hourSlot, key } of candidateKeys) {
      this.slots.push({
        id: this.nextSlotId++,
        bookingId: id,
        fieldId,
        bookingDate,
        hourSlot,
        activeSlotKey: key,
      });
    }

    return booking;
  }

  confirmBookingByCode(code) {
    for (const booking of this.bookings.values()) {
      if (booking.code === code) {
        booking.status = BOOKING_STATUS.CONFIRMED;
        booking.holdExpiresAt = null;
        return booking;
      }
    }
    return null;
  }

  getBookingByCode(code) {
    for (const booking of this.bookings.values()) {
      if (booking.code === code) return booking;
    }
    return null;
  }

  isSlotAvailable(fieldId, bookingDate, hourSlot) {
    const key = buildSlotKey(fieldId, bookingDate, hourSlot);
    return !this.slots.some((s) => s.activeSlotKey === key);
  }

  /**
   * Thực thi giống transaction SQL Server nguyên tử ở SqlServerBookingStore:
   * chỉ khóa/chuyển sang EXPIRED các đơn vẫn đang là TEMP_LOCKED và holdExpiresAt < cutoff,
   * sau đó giải phóng đúng các slot thuộc các đơn vừa chuyển trạng thái.
   */
  async releaseExpiredTempLocked(cutoff, cancelReason, { beforeAtomicUpdate } = {}) {
    const candidateIds = [];
    for (const booking of this.bookings.values()) {
      if (
        booking.status === BOOKING_STATUS.TEMP_LOCKED &&
        booking.holdExpiresAt !== null &&
        booking.holdExpiresAt.getTime() < cutoff.getTime()
      ) {
        candidateIds.push(booking.id);
      }
    }

    // Hook cho test mô phỏng race condition (vd thanh toán QR hoàn tất ngay trước UPDATE nguyên tử)
    if (typeof beforeAtomicUpdate === 'function') {
      await beforeAtomicUpdate(candidateIds);
    }

    const expiredIds = new Set();
    const expiredCodes = [];
    for (const id of candidateIds) {
      const booking = this.bookings.get(id);
      if (
        booking &&
        booking.status === BOOKING_STATUS.TEMP_LOCKED &&
        booking.holdExpiresAt !== null &&
        booking.holdExpiresAt.getTime() < cutoff.getTime()
      ) {
        booking.status = BOOKING_STATUS.EXPIRED;
        booking.cancelReason = cancelReason;
        expiredIds.add(id);
        expiredCodes.push(booking.code);
      }
    }

    const releasedSlotKeys = [];
    if (expiredIds.size > 0) {
      for (const slot of this.slots) {
        if (expiredIds.has(slot.bookingId) && slot.activeSlotKey !== null) {
          releasedSlotKeys.push(slot.activeSlotKey);
          slot.activeSlotKey = null;
        }
      }
    }

    return {
      expiredCount: expiredCodes.length,
      expiredCodes,
      releasedSlotKeys,
    };
  }
}
