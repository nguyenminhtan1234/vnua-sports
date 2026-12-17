/**
 * Trạng thái đơn thống nhất giữa Backend, Frontend và Worker (khớp docs/openapi.yaml).
 */
export const BOOKING_STATUS = Object.freeze({
  TEMP_LOCKED: 'TEMP_LOCKED',
  PENDING_CONFIRMATION: 'PENDING_CONFIRMATION',
  CONFIRMED: 'CONFIRMED',
  IN_USE: 'IN_USE',
  PENDING_PAYMENT: 'PENDING_PAYMENT',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
  EXPIRED: 'EXPIRED',
});

export const DEFAULT_HOLD_TTL_MINUTES = 10;
export const DEFAULT_CRON_INTERVAL_MS = 30_000;
export const DEFAULT_CANCEL_REASON = 'Hết thời gian giữ chỗ QR (10 phút)';

/**
 * Tạo khóa slot duy nhất tương ứng ràng buộc UNIQUE `active_slot_key` ở DB.
 * @param {number} fieldId
 * @param {string} bookingDate - YYYY-MM-DD
 * @param {number} hourSlot - Giờ bắt đầu của slot 30 phút (vd 17.5 = 17:30)
 */
export function buildSlotKey(fieldId, bookingDate, hourSlot) {
  return `${fieldId}_${bookingDate}_${hourSlot}`;
}
