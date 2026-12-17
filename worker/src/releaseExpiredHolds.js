import { DEFAULT_CANCEL_REASON, DEFAULT_CRON_INTERVAL_MS } from './constants.js';

/**
 * Quét và hủy các đơn ở trạng thái TEMP_LOCKED đã quá hạn `holdExpiresAt < now`,
 * đồng thời giải phóng toàn bộ slot gắn với các đơn vừa hết hạn đó.
 *
 * Việc kiểm tra & cập nhật `status = 'TEMP_LOCKED' AND holdExpiresAt < now` được
 * thực thi nguyên tử ở tầng store để tránh giải phóng nhầm đơn vừa thanh toán thành công.
 */
export async function releaseExpiredHolds({
  store,
  now = new Date(),
  cancelReason = DEFAULT_CANCEL_REASON,
  logger = console,
}) {
  if (!store || typeof store.releaseExpiredTempLocked !== 'function') {
    throw new TypeError('store.releaseExpiredTempLocked(now, cancelReason) is required');
  }

  const cutoff = now instanceof Date ? now : new Date(now);
  if (Number.isNaN(cutoff.getTime())) {
    throw new TypeError('Invalid cutoff timestamp');
  }

  const result = await store.releaseExpiredTempLocked(cutoff, cancelReason);
  if (result.expiredCount > 0) {
    logger.info?.(
      `[Worker] Đã hủy ${result.expiredCount} đơn TEMP_LOCKED quá hạn (${result.expiredCodes.join(', ')}) và mở lại ${result.releasedSlotKeys.length} slot.`
    );
  }
  return result;
}

/**
 * Khởi chạy vòng lặp worker định kỳ với khóa chống chạy chồng chéo (in-flight guard).
 */
export function startReleaseExpiredSlotsWorker({
  store,
  intervalMs = DEFAULT_CRON_INTERVAL_MS,
  cancelReason = DEFAULT_CANCEL_REASON,
  logger = console,
}) {
  let running = false;

  const tick = async () => {
    if (running) return null;
    running = true;
    try {
      return await releaseExpiredHolds({ store, now: new Date(), cancelReason, logger });
    } catch (err) {
      logger.error?.('[Worker] Lỗi khi giải phóng slot tạm khóa quá hạn:', err.message);
      return null;
    } finally {
      running = false;
    }
  };

  // Chạy ngay một lượt khi khởi động, sau đó lặp theo chu kỳ
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref?.();

  return {
    tick,
    stop() {
      clearInterval(timer);
    },
  };
}
