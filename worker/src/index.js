import { DEFAULT_CANCEL_REASON, DEFAULT_CRON_INTERVAL_MS } from './constants.js';
import { releaseExpiredHolds, startReleaseExpiredSlotsWorker } from './releaseExpiredHolds.js';
import { MemoryBookingStore } from './stores/memoryStore.js';
import { PostgresBookingStore } from './stores/postgresStore.js';
import { SqlServerBookingStore } from './stores/sqlServerStore.js';

async function createStore() {
  const mode = (process.env.STORE_MODE || 'sqlserver').toLowerCase();
  if (mode === 'memory') {
    return new MemoryBookingStore();
  }
  if (mode === 'postgres') {
    return PostgresBookingStore.createFromEnv(process.env.DATABASE_URL);
  }
  return SqlServerBookingStore.createFromEnv(process.env.DATABASE_URL);
}

async function main() {
  const runOnce = process.argv.includes('--once');
  const intervalMs = Number(process.env.CRON_INTERVAL_MS || DEFAULT_CRON_INTERVAL_MS);
  const cancelReason = process.env.HOLD_EXPIRE_REASON || DEFAULT_CANCEL_REASON;
  const store = await createStore();

  if (runOnce) {
    try {
      const result = await releaseExpiredHolds({ store, cancelReason });
      console.log(JSON.stringify(result));
    } finally {
      await store.close?.();
    }
    return;
  }

  console.info(`[Worker] Khởi động cron giải phóng slot tạm khóa mỗi ${intervalMs}ms.`);
  const worker = startReleaseExpiredSlotsWorker({ store, intervalMs, cancelReason });

  const shutdown = async (signal) => {
    console.info(`[Worker] Nhận tín hiệu ${signal}, đang dừng an toàn...`);
    worker.stop();
    await store.close?.();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('[Worker] Lỗi khởi động:', err);
  process.exit(1);
});
