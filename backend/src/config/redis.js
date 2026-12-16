const Redis = require('ioredis');

const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: Number(process.env.REDIS_PORT) || 6379,
  maxRetriesPerRequest: 3,
  lazyConnect: true,
});

redis.on('error', (err) => {
  console.error('[Redis] Lỗi kết nối:', err.message);
});

/**
 * Khóa phân tán (Distributed Lock) chống đặt trùng slot đồng thời.
 * @param {string} lockKey - VD: `lock:slot:${fieldId}:${bookingDate}:${timeSlotId}`
 * @param {number} ttlSeconds - Thời gian tự nhả khóa (mặc định 15 giây cho 1 transaction đặt sân)
 */
async function acquireSlotLock(lockKey, ttlSeconds = 15) {
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const result = await redis.set(lockKey, token, 'EX', ttlSeconds, 'NX');
  return result === 'OK' ? token : null;
}

async function releaseSlotLock(lockKey, token) {
  const script = `
    if redis.call("get", KEYS[1]) == ARGV[1] then
      return redis.call("del", KEYS[1])
    else
      return 0
    end
  `;
  await redis.eval(script, 1, lockKey, token);
}

module.exports = { redis, acquireSlotLock, releaseSlotLock };
