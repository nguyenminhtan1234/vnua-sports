const { prisma } = require('../config/prisma');
const bookingService = require('../services/booking.service');
const { sendSuccess, sendError } = require('../utils/apiResponse');

async function createBooking(req, res, next) {
  try {
    const { fieldId, bookingDate, timeSlotIds, services, paymentMethod, note } = req.body;
    const booking = await bookingService.createBooking({
      userId: req.user.id,
      fieldId: Number(fieldId),
      bookingDateStr: bookingDate,
      timeSlotIds: (timeSlotIds || []).map(Number),
      services,
      paymentMethod: paymentMethod || 'QR_TRANSFER',
      note,
    });
    return sendSuccess(res, booking, 'Đặt sân thành công.', 201);
  } catch (err) {
    return next(err);
  }
}

async function getMyBookings(req, res, next) {
  try {
    const bookings = await prisma.booking.findMany({
      where: { userId: req.user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        field: true,
        slots: { include: { timeSlot: true } },
        services: { include: { service: true } },
      },
    });
    return sendSuccess(res, bookings);
  } catch (err) {
    return next(err);
  }
}

/**
 * POST /api/bookings/:id/simulate-qr
 * Mô phỏng khách hàng quét mã QR thanh toán thành công (cọc hoặc toàn bộ).
 */
async function simulateQrPayment(req, res, next) {
  try {
    const bookingId = Number(req.params.id);
    const payFull = Boolean(req.body?.payFull);

    const updated = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking || booking.userId !== req.user.id) {
        return null;
      }
      if (booking.status !== 'TEMP_LOCKED') {
        throw Object.assign(new Error('Đơn đặt sân không ở trạng thái chờ thanh toán QR.'), { statusCode: 400 });
      }
      if (booking.holdExpiresAt && booking.holdExpiresAt < new Date()) {
        throw Object.assign(new Error('Đã quá 10 phút giữ chỗ. Vui lòng đặt lại.'), { statusCode: 409 });
      }

      const amountToPay = payFull ? booking.totalAmount : booking.depositAmount;
      await tx.payment.create({
        data: {
          bookingId: booking.id,
          amount: amountToPay,
          method: 'QR_TRANSFER',
          isDeposit: !payFull,
          isSimulated: true,
          transactionRef: `SIM-QR-${booking.bookingCode}-${Date.now()}`,
          note: 'Mô phỏng thanh toán QR thành công',
        },
      });

      return tx.booking.update({
        where: { id: booking.id },
        data: {
          status: 'CONFIRMED',
          paymentStatus: payFull ? 'FULLY_PAID' : 'DEPOSIT_PAID',
          paidAmount: amountToPay,
          holdExpiresAt: null,
        },
      });
    });

    if (!updated) {
      return sendError(res, 'Không tìm thấy đơn đặt sân.', 404);
    }
    return sendSuccess(res, updated, 'Thanh toán QR thành công.');
  } catch (err) {
    return next(err);
  }
}

async function cancelBooking(req, res, next) {
  try {
    const bookingId = Number(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking || (booking.userId !== req.user.id && req.user.role === 'CUSTOMER')) {
      return sendError(res, 'Không tìm thấy đơn đặt sân.', 404);
    }
    if (['IN_USE', 'COMPLETED', 'CANCELLED', 'EXPIRED'].includes(booking.status)) {
      return sendError(res, 'Không thể hủy đơn ở trạng thái hiện tại.', 400);
    }

    const cancelled = await prisma.$transaction(async (tx) => {
      await tx.bookingSlot.updateMany({
        where: { bookingId },
        data: { activeSlotKey: null },
      });
      return tx.booking.update({
        where: { id: bookingId },
        data: {
          status: 'CANCELLED',
          cancelReason: req.body?.reason || 'Khách hàng hủy đơn',
        },
      });
    });

    return sendSuccess(res, cancelled, 'Đã hủy đơn đặt sân và nhả khung giờ.');
  } catch (err) {
    return next(err);
  }
}

module.exports = { createBooking, getMyBookings, simulateQrPayment, cancelBooking };
