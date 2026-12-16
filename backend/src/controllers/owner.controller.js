const { prisma } = require('../config/prisma');
const { sendSuccess } = require('../utils/apiResponse');

async function upsertPricingRule(req, res, next) {
  try {
    const { fieldId = null, name, dayType, slotType, multiplier, overridePrice = null, isActive = true } = req.body;
    const existing = await prisma.pricingRule.findFirst({
      where: { fieldId: fieldId ? Number(fieldId) : null, dayType, slotType },
    });

    const rule = existing
      ? await prisma.pricingRule.update({
          where: { id: existing.id },
          data: { name, multiplier, overridePrice, isActive },
        })
      : await prisma.pricingRule.create({
          data: { fieldId: fieldId ? Number(fieldId) : null, name, dayType, slotType, multiplier, overridePrice, isActive },
        });

    return sendSuccess(res, rule, 'Cập nhật cấu hình giá thành công.');
  } catch (err) {
    return next(err);
  }
}

async function upsertService(req, res, next) {
  try {
    const { code, name, category, unit, price, stock = 100, isActive = true } = req.body;
    const service = await prisma.service.upsert({
      where: { code },
      update: { name, category, unit, price: Number(price), stock: Number(stock), isActive },
      create: { code, name, category, unit, price: Number(price), stock: Number(stock), isActive },
    });
    return sendSuccess(res, service, 'Cập nhật dịch vụ phụ thành công.');
  } catch (err) {
    return next(err);
  }
}

async function getRevenueReport(req, res, next) {
  try {
    const from = req.query.from ? new Date(`${req.query.from}T00:00:00.000Z`) : new Date(Date.now() - 30 * 86400000);
    const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999Z`) : new Date();

    const payments = await prisma.payment.findMany({
      where: { paidAt: { gte: from, lte: to } },
      select: { amount: true, method: true, paidAt: true },
    });

    const totalRevenue = payments.reduce((sum, p) => sum + p.amount, 0);
    return sendSuccess(res, { from, to, totalRevenue, transactionsCount: payments.length, payments });
  } catch (err) {
    return next(err);
  }
}

async function getOccupancyReport(req, res, next) {
  try {
    const dateStr = req.query.date || new Date().toISOString().slice(0, 10);
    const targetDate = new Date(`${dateStr}T00:00:00.000Z`);

    const [totalFields, totalSlots, bookedSlots] = await Promise.all([
      prisma.field.count({ where: { status: 'ACTIVE' } }),
      prisma.timeSlot.count({ where: { isActive: true } }),
      prisma.bookingSlot.count({
        where: { bookingDate: targetDate, activeSlotKey: { not: null } },
      }),
    ]);

    const capacity = totalFields * totalSlots;
    const occupancyRate = capacity > 0 ? Number(((bookedSlots / capacity) * 100).toFixed(2)) : 0;

    return sendSuccess(res, { date: dateStr, totalFields, totalSlots, capacity, bookedSlots, occupancyRate });
  } catch (err) {
    return next(err);
  }
}

module.exports = { upsertPricingRule, upsertService, getRevenueReport, getOccupancyReport };
