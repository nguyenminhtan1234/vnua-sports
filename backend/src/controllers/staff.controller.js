const { prisma } = require('../config/prisma');
const { sendSuccess, sendError } = require('../utils/apiResponse');

async function checkInBooking(req, res, next) {
  try {
    const bookingId = Number(req.params.id);
    const booking = await prisma.booking.findUnique({ where: { id: bookingId } });
    if (!booking) return sendError(res, 'Không tìm thấy đơn đặt sân.', 404);
    if (!['CONFIRMED', 'PENDING_CASH'].includes(booking.status)) {
      return sendError(res, 'Chỉ có thể check-in đơn ở trạng thái Đã đặt hoặc Chờ tiền mặt.', 400);
    }

    const updated = await prisma.booking.update({
      where: { id: bookingId },
      data: {
        status: 'IN_USE',
        checkedInAt: new Date(),
        checkedInById: req.user.id,
      },
    });
    return sendSuccess(res, updated, 'Check-in nhận sân thành công.');
  } catch (err) {
    return next(err);
  }
}

async function confirmCashPayment(req, res, next) {
  try {
    const bookingId = Number(req.params.id);
    const updated = await prisma.$transaction(async (tx) => {
      const booking = await tx.booking.findUnique({ where: { id: bookingId } });
      if (!booking) return null;

      const remaining = Math.max(0, booking.totalAmount - booking.paidAmount);
      if (remaining > 0) {
        await tx.payment.create({
          data: {
            bookingId,
            amount: remaining,
            method: 'CASH',
            isDeposit: false,
            confirmedById: req.user.id,
            transactionRef: `CASH-${booking.bookingCode}-${Date.now()}`,
            note: req.body?.note || 'Nhân viên xác nhận thu tiền mặt tại sân',
          },
        });
      }

      return tx.booking.update({
        where: { id: bookingId },
        data: {
          paidAmount: booking.totalAmount,
          paymentStatus: 'FULLY_PAID',
          status: booking.status === 'PENDING_CASH' ? 'CONFIRMED' : booking.status,
        },
      });
    });

    if (!updated) return sendError(res, 'Không tìm thấy đơn đặt sân.', 404);
    return sendSuccess(res, updated, 'Xác nhận thu tiền mặt thành công.');
  } catch (err) {
    return next(err);
  }
}

async function createMaintenance(req, res, next) {
  try {
    const { fieldId, maintenanceDate, timeSlotId, reason } = req.body;
    const item = await prisma.fieldMaintenance.create({
      data: {
        fieldId: Number(fieldId),
        maintenanceDate: new Date(`${maintenanceDate}T00:00:00.000Z`),
        timeSlotId: timeSlotId ? Number(timeSlotId) : null,
        reason: reason || 'Bảo trì định kỳ',
        createdById: req.user.id,
      },
    });
    return sendSuccess(res, item, 'Đã khóa bảo trì sân.', 201);
  } catch (err) {
    return next(err);
  }
}

async function removeMaintenance(req, res, next) {
  try {
    const id = Number(req.params.id);
    const updated = await prisma.fieldMaintenance.update({
      where: { id },
      data: { isActive: false },
    });
    return sendSuccess(res, updated, 'Đã mở khóa bảo trì.');
  } catch (err) {
    return next(err);
  }
}

module.exports = { checkInBooking, confirmCashPayment, createMaintenance, removeMaintenance };
