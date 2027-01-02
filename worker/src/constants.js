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

// Khóa dùng trong bộ nhớ. Giờ bắt đầu viết dưới dạng thập phân, ví dụ 17.5 là 17:30.
export function buildSlotKey(fieldId, bookingDate, hourSlot) {
  return `${fieldId}_${bookingDate}_${hourSlot}`;
}
