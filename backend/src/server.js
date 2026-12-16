require('dotenv').config();
const app = require('./app');
const { disconnectPrisma } = require('./config/prisma');
const { redis } = require('./config/redis');
const { startReleaseExpiredSlotsJob } = require('./jobs/releaseExpiredSlots');

const PORT = Number(process.env.PORT) || 5000;

const server = app.listen(PORT, () => {
  console.log(`🚀 VNUA SPORTS API đang chạy tại http://localhost:${PORT}`);
});

const jobTimer = startReleaseExpiredSlotsJob(30000);

async function shutdown() {
  console.log('\n🛑 Đang tắt server...');
  clearInterval(jobTimer);
  server.close(async () => {
    await disconnectPrisma();
    redis.disconnect();
    process.exit(0);
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
