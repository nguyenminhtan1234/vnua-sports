import { BOOKING_STATUS, buildSlotKey } from '../constants.js';

// Lưu trạng thái giữ sân trong bộ nhớ theo activeSlotKey.
export class MemoryBookingStore {
  constructor() {
    this.nextBookingId = 1;
    this.nextSlotId = 1;
    this.bookings = new Map();
    this.slots = [];
  }

  // Từ chối cả lượt đặt nếu có ít nhất một ô bị trùng.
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

  // Bản này chỉ xử lý đơn TEMP_LOCKED có hạn giữ chỗ trước mốc quét.
  // SQL Server tính cả thời điểm đúng hạn và xử lý thêm đơn chờ xác nhận chưa cọc khi hết giờ thuê.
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

    // Mô phỏng khách trả tiền giữa lúc tìm đơn quá hạn và lúc cập nhật.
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
