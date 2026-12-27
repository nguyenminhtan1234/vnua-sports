export function getVietnamDateString(date) {
  return new Date(date.getTime() + 7 * 3600000).toISOString().slice(0, 10);
}

export function getBookingTimeBoundsUtc(date, startHour, minutes) {
  const startUtcMs = Date.parse(date + 'T00:00:00+07:00') + Math.round(Number(startHour) * 3600000);
  return { startUtcMs, endUtcMs: startUtcMs + Number(minutes) * 60000 };
}

// Tính cả lúc Worker chưa kịp quét. Không tự đóng bất kỳ đơn nào đã nhận tiền.
export function isPendingExpired(row, now) {
  if (row.status !== 'PENDING_CONFIRMATION' || Number(row.paid ?? 0) !== 0) return false;
  return getBookingTimeBoundsUtc(row.booking_date, row.start_hour, row.minutes).endUtcMs <= now;
}
