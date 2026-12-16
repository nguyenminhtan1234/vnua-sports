const { prisma } = require('../config/prisma');
const { acquireSlotLock, releaseSlotLock } = require('../config/redis');
const { AppError } = require('../utils/apiResponse');
const { generateBookingCode } = require('../utils/bookingCode');
const { calculateSlotPrice } = require('./pricing.service');

const HOLD_MINUTES = 10;

/**
 * Tạo đơn đặt sân với cơ chế chống trùng lịch 2 lớp:
 * Lớp 1: Redis Distributed Lock theo (fieldId, bookingDate, timeSlotId)
 * Lớp 2: PostgreSQL Transaction + SELECT ... FOR UPDATE + Unique index activeSlotKey (409 Conflict)
 */
async function createBooking({ userId, fieldId, bookingDateStr, timeSlotIds, services = [], paymentMethod, note }) {
  const bookingDate = new Date(`${bookingDateStr}T00:00:00.000Z`);
  if (Number.isNaN(bookingDate.getTime())) {
    throw new AppError('Ngày đặt sân không hợp lệ (định dạng YYYY-MM-DD).', 400);
  }
  if (!Array.isArray(timeSlotIds) || timeSlotIds.length === 0) {
    throw new AppError('Vui lòng chọn ít nhất 1 khung giờ.', 400);
  }

  const lockEntries = [];
  try {
    // Lớp 1: Khóa Redis cho từng slot được chọn
    for (const slotId of timeSlotIds) {
      const key = `lock:slot:${fieldId}:${bookingDateStr}:${slotId}`;
      const token = await acquireSlotLock(key, 15);
      if (!token) {
        throw new AppError('Khung giờ đang có người khác thao tác đặt. Vui lòng thử lại sau giây lát.', 409);
      }
      lockEntries.push({ key, token });
    }

    // Lớp 2: Transaction DB với khóa dòng & ràng buộc activeSlotKey
    return await prisma.$transaction(async (tx) => {
      // Khóa dòng sân (SELECT ... FOR UPDATE) để tuần tự hóa kiểm tra bảo trì & tồn tại
      const lockedFields = await tx.$queryRaw`SELECT id, base_price, deposit_percent, status FROM fields WHERE id = ${fieldId} FOR UPDATE`;
      if (!lockedFields.length) {
        throw new AppError('Không tìm thấy sân bóng.', 404);
      }
      const fieldRow = lockedFields[0];
      if (fieldRow.status !== 'ACTIVE') {
        throw new AppError('Sân bóng hiện đang bảo trì hoặc tạm ngừng hoạt động.', 409);
      }

      const field = {
        id: fieldRow.id,
        basePrice: fieldRow.base_price,
        depositPercent: fieldRow.deposit_percent,
      };

      // Kiểm tra bảo trì theo ngày hoặc khung giờ
      const maintenances = await tx.fieldMaintenance.findMany({
        where: {
          fieldId,
          maintenanceDate: bookingDate,
          isActive: true,
          OR: [{ timeSlotId: null }, { timeSlotId: { in: timeSlotIds } }],
        },
      });
      if (maintenances.length > 0) {
        throw new AppError('Sân hoặc khung giờ đã chọn đang trong lịch bảo trì.', 409);
      }

      const timeSlots = await tx.timeSlot.findMany({
        where: { id: { in: timeSlotIds }, isActive: true },
      });
      if (timeSlots.length !== timeSlotIds.length) {
        throw new AppError('Một hoặc nhiều khung giờ không hợp lệ.', 400);
      }

      let fieldSubtotal = 0;
      const slotCreateData = [];
      for (const ts of timeSlots) {
        const priced = await calculateSlotPrice(field, ts, bookingDate);
        fieldSubtotal += priced.unitPrice;
        slotCreateData.push({
          fieldId,
          bookingDate,
          timeSlotId: ts.id,
          unitPrice: priced.unitPrice,
          slotType: priced.slotType,
          dayType: priced.dayType,
          activeSlotKey: `${fieldId}_${bookingDateStr}_${ts.id}`,
        });
      }

      // Tính dịch vụ phụ (nếu có)
      let serviceSubtotal = 0;
      const serviceCreateData = [];
      for (const item of services) {
        if (!item.quantity || item.quantity <= 0) continue;
        const srv = await tx.service.findUnique({ where: { id: item.serviceId } });
        if (!srv || !srv.isActive) {
          throw new AppError(`Dịch vụ ID ${item.serviceId} không khả dụng.`, 400);
        }
        const subtotal = srv.price * item.quantity;
        serviceSubtotal += subtotal;
        serviceCreateData.push({
          serviceId: srv.id,
          quantity: item.quantity,
          unitPrice: srv.price,
          subtotal,
        });
      }

      const totalAmount = fieldSubtotal + serviceSubtotal;
      const depositAmount = Math.round((totalAmount * field.depositPercent) / 100);
      const isQR = paymentMethod === 'QR_TRANSFER';

      const countToday = await tx.booking.count({ where: { bookingDate } });
      const bookingCode = generateBookingCode(bookingDate, countToday + 1);

      return tx.booking.create({
        data: {
          bookingCode,
          userId,
          fieldId,
          bookingDate,
          status: isQR ? 'TEMP_LOCKED' : 'PENDING_CASH',
          paymentMethod,
          paymentStatus: 'UNPAID',
          fieldSubtotal,
          serviceSubtotal,
          totalAmount,
          depositAmount,
          paidAmount: 0,
          holdExpiresAt: isQR ? new Date(Date.now() + HOLD_MINUTES * 60 * 1000) : null,
          note: note || null,
          slots: { create: slotCreateData },
          ...(serviceCreateData.length > 0 ? { services: { create: serviceCreateData } } : {}),
        },
        include: {
          field: true,
          slots: { include: { timeSlot: true } },
          services: { include: { service: true } },
        },
      });
    });
  } finally {
    await Promise.allSettled(lockEntries.map(({ key, token }) => releaseSlotLock(key, token)));
  }
}

module.exports = { createBooking, HOLD_MINUTES };
