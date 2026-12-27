import { fieldService as defaultFields } from './field.service.js';
import { formatHour, getRateMeta } from './pricing.service.js';

// Tương thích màn hình cũ dùng ô 60 phút. Không có kho lịch hay khóa riêng.
export function createScheduleService(fields = defaultFields) {
  async function getSchedule({ date, courtId, sportType, players } = {}) {
    const day = date ?? new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
    const schedule = await fields.getScheduleMatrix(day, players);
    const prices = new Map((await fields.listFields()).map(field => [field.id, field.rates]));
    const timeSlots = [];
    for (let hour = schedule.openHour; hour < schedule.closeHour; hour++) {
      const startTime = formatHour(hour);
      const endTime = formatHour(hour + 1);
      timeSlots.push({
        id: 'slot-' + startTime.slice(0, 2), startHour: hour, startTime, endTime,
        label: startTime + ' - ' + endTime,
      });
    }
    const summary = { totalSlots: 0, available: 0, locked: 0, booked: 0 };
    const courts = schedule.fields
      .filter(f => (!courtId || f.id === Number(courtId)) &&
        (!sportType || String(sportType).toUpperCase() === 'FOOTBALL'))
      .map(field => {
        const rates = prices.get(field.id);
        const slots = timeSlots.map((time, i) => {
          const pair = field.slots.slice(i * 2, i * 2 + 2);
          const states = pair.map(s => s.state);
          const status = states.every(state => state === 0) ? 'AVAILABLE'
            : states.some(state => state === 1 || state === 3) ? 'BOOKED' : 'LOCKED';
          summary.totalSlots++;
          summary[status.toLowerCase()]++;
          const price = getRateMeta(schedule.date, time.startHour, rates);
          return {
            slotId: time.id, startTime: time.startTime, endTime: time.endTime, label: time.label,
            price: price.ratePerHour, rateIndex: price.rateIndex, tier: price.tier,
            isGoldenHour: price.isGoldenHour, dayGroup: price.dayGroup, status,
            lockExpiresAt: null, lockedBy: null, bookingId: null,
          };
        });
        return { id: field.id, name: field.name, sportType: 'FOOTBALL', rates, pricePerHour: rates[0], slots };
      });
    return { date: schedule.date, summary, timeSlots, courts };
  }
  return { getSchedule };
}
