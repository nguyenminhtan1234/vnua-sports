const { prisma } = require('../config/prisma');
const { sendSuccess, sendError } = require('../utils/apiResponse');
const { calculateSlotPrice } = require('../services/pricing.service');

async function getFields(req, res, next) {
  try {
    const fields = await prisma.field.findMany({ orderBy: { id: 'asc' } });
    return sendSuccess(res, fields);
  } catch (err) {
    return next(err);
  }
}

async function getFieldById(req, res, next) {
  try {
    const id = Number(req.params.id);
    const field = await prisma.field.findUnique({
      where: { id },
      include: { pricingRules: { where: { isActive: true } } },
    });
    if (!field) {
      return sendError(res, 'Không tìm thấy sân bóng.', 404);
    }
    return sendSuccess(res, field);
  } catch (err) {
    return next(err);
  }
}

/**
 * GET /api/fields/schedule?date=YYYY-MM-DD&session=MORNING|AFTERNOON|EVENING
 * Trả về ma trận Sân x Khung giờ với 5 trạng thái: AVAILABLE, TEMP_LOCKED, BOOKED, IN_USE, MAINTENANCE.
 */
async function getScheduleMatrix(req, res, next) {
  try {
    const dateStr = req.query.date || new Date().toISOString().slice(0, 10);
    const targetDate = new Date(`${dateStr}T00:00:00.000Z`);
    const sessionFilter = req.query.session;

    const [fields, timeSlots, activeBookingSlots, maintenances] = await Promise.all([
      prisma.field.findMany({ orderBy: { id: 'asc' } }),
      prisma.timeSlot.findMany({
        where: { isActive: true, ...(sessionFilter ? { session: sessionFilter } : {}) },
        orderBy: { sortOrder: 'asc' },
      }),
      prisma.bookingSlot.findMany({
        where: {
          bookingDate: targetDate,
          activeSlotKey: { not: null },
        },
        include: {
          booking: {
            select: { id: true, bookingCode: true, status: true, holdExpiresAt: true },
          },
        },
      }),
      prisma.fieldMaintenance.findMany({
        where: { maintenanceDate: targetDate, isActive: true },
      }),
    ]);

    const matrix = await Promise.all(
      fields.map(async (field) => {
        const slots = await Promise.all(
          timeSlots.map(async (ts) => {
            const priced = await calculateSlotPrice(field, ts, targetDate);

            // 1. Kiểm tra bảo trì toàn sân hoặc bảo trì theo ngày/khung giờ
            const isMaintained =
              field.status === 'MAINTENANCE' ||
              maintenances.some(
                (m) => m.fieldId === field.id && (m.timeSlotId === null || m.timeSlotId === ts.id)
              );

            if (isMaintained) {
              return { timeSlot: ts, status: 'MAINTENANCE', price: priced.unitPrice };
            }

            // 2. Kiểm tra đơn đặt đang giữ slot
            const matched = activeBookingSlots.find(
              (bs) => bs.fieldId === field.id && bs.timeSlotId === ts.id
            );

            if (!matched) {
              return { timeSlot: ts, status: 'AVAILABLE', price: priced.unitPrice };
            }

            const bStatus = matched.booking.status;
            let matrixStatus = 'BOOKED';
            if (bStatus === 'TEMP_LOCKED') matrixStatus = 'TEMP_LOCKED';
            else if (bStatus === 'IN_USE') matrixStatus = 'IN_USE';

            return {
              timeSlot: ts,
              status: matrixStatus,
              bookingStatus: bStatus,
              bookingCode: matched.booking.bookingCode,
              holdExpiresAt: matched.booking.holdExpiresAt,
              price: priced.unitPrice,
            };
          })
        );

        return { field, slots };
      })
    );

    return sendSuccess(res, { date: dateStr, matrix });
  } catch (err) {
    return next(err);
  }
}

module.exports = { getFields, getFieldById, getScheduleMatrix };
