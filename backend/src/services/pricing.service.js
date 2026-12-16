const { prisma } = require('../config/prisma');

function getDayType(date) {
  const day = date.getUTCDay(); // 0 = CN, 6 = T7
  return day === 0 || day === 6 ? 'WEEKEND' : 'WEEKDAY';
}

/**
 * Tính giá 1 khung giờ dựa trên Field.basePrice, TimeSlot.slotType (NORMAL|PEAK)
 * và ngày đá (WEEKDAY|WEEKEND), ưu tiên rule riêng của sân rồi mới tới rule mặc định.
 */
async function calculateSlotPrice(field, timeSlot, bookingDate) {
  const dayType = getDayType(bookingDate);

  const fieldRule = await prisma.pricingRule.findFirst({
    where: {
      fieldId: field.id,
      dayType,
      slotType: timeSlot.slotType,
      isActive: true,
    },
  });

  const globalRule =
    fieldRule ||
    (await prisma.pricingRule.findFirst({
      where: {
        fieldId: null,
        dayType,
        slotType: timeSlot.slotType,
        isActive: true,
      },
    }));

  if (globalRule?.overridePrice != null) {
    return {
      unitPrice: globalRule.overridePrice,
      dayType,
      slotType: timeSlot.slotType,
    };
  }

  const multiplier = globalRule ? Number(globalRule.multiplier) : 1.0;
  const durationRatio = (timeSlot.durationMinutes || 60) / 60;
  const unitPrice = Math.round(field.basePrice * durationRatio * multiplier);

  return {
    unitPrice,
    dayType,
    slotType: timeSlot.slotType,
  };
}

module.exports = { getDayType, calculateSlotPrice };
