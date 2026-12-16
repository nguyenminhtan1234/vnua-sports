const { prisma } = require('../config/prisma');

/**
 * Tự động nhả các đơn ở trạng thái TEMP_LOCKED (Tạm khóa) đã quá 10 phút chưa thanh toán QR.
 */
async function releaseExpiredHolds() {
  const now = new Date();
  const expiredBookings = await prisma.booking.findMany({
    where: {
      status: 'TEMP_LOCKED',
      holdExpiresAt: { lt: now },
    },
    select: { id: true, bookingCode: true },
  });

  if (expiredBookings.length === 0) return 0;

  const ids = expiredBookings.map((b) => b.id);
  await prisma.$transaction([
    prisma.bookingSlot.updateMany({
      where: { bookingId: { in: ids } },
      data: { activeSlotKey: null },
    }),
    prisma.booking.updateMany({
      where: { id: { in: ids }, status: 'TEMP_LOCKED' },
      data: {
        status: 'EXPIRED',
        cancelReason: 'Hết thời gian giữ chỗ QR (10 phút)',
      },
    }),
  ]);

  console.log(`[Job] Đã tự động nhả ${ids.length} đơn Tạm khóa quá hạn.`);
  return ids.length;
}

function startReleaseExpiredSlotsJob(intervalMs = 30000) {
  const timer = setInterval(() => {
    releaseExpiredHolds().catch((err) => {
      console.error('[Job releaseExpiredHolds] Lỗi:', err.message);
    });
  }, intervalMs);
  return timer;
}

module.exports = { releaseExpiredHolds, startReleaseExpiredSlotsJob };
