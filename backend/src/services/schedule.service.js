import { fieldService as defaultFields } from './field.service.js';
import { bookingService as defaultBookings } from './booking.service.js';
import { formatHour, getRateMeta } from './pricing.service.js';
import { getVietnamDateString } from '../utils/bookingTime.js';
import { AppError } from '../utils/apiResponse.js';

const LEGACY_SLOT_ID_REGEX = /^slot-(\d{2})$/;

function parseLegacySlotId(slotId) {
  const match = LEGACY_SLOT_ID_REGEX.exec(String(slotId || '').trim());
  if (!match) {
    throw new AppError(400, 'slotId không hợp lệ (định dạng slot-06 đến slot-21)');
  }
  const hour = Number(match[1]);
  if (!Number.isInteger(hour) || hour < 6 || hour > 21) {
    throw new AppError(400, 'slotId ngoài khung giờ hoạt động (06:00 – 22:00)');
  }
  return hour;
}

function normalizeLegacySlotPayload(body = {}, forcedPaymentMethod = undefined) {
  const payload = {
    fieldId: body.fieldId ?? body.courtId,
    date: body.bookingDate ?? body.date,
    contactName: body.contactName,
    contactPhone: body.contactPhone,
    contactEmail: body.contactEmail,
    extras: body.extras,
    expectedBill: body.expectedBill,
    paymentMethod: forcedPaymentMethod ?? body.paymentMethod ?? 'AT_FIELD',
  };

  if (Array.isArray(body.slotIndices)) {
    payload.slotIndices = body.slotIndices;
  } else if (Array.isArray(body.timeSlotIds)) {
    payload.timeSlotIds = body.timeSlotIds;
  } else if (
    body.slotId !== undefined &&
    body.hour === undefined &&
    body.startHour === undefined
  ) {
    payload.hour = parseLegacySlotId(body.slotId);
    payload.minutes = body.minutes !== undefined ? Number(body.minutes) : 60;
  } else {
    payload.hour = body.startHour ?? body.hour;
    payload.minutes = body.minutes;
  }

  return payload;
}

function requireBookingCode(body = {}) {
  const code = String(body?.code ?? body?.bookingCode ?? '').trim().toUpperCase();
  if (!code) {
    throw new AppError(400, 'Thiếu mã đơn đặt sân (code hoặc bookingCode)');
  }
  return code;
}

// Adapter tương thích màn hình cũ dùng ô 60 phút. Mọi thao tác ghi đều đi qua booking.service.js.
export function createScheduleService(fields = defaultFields, bookings = defaultBookings) {
  async function getSchedule({ date, courtId, sportType, players } = {}) {
    let parsedCourtId = null;
    if (courtId !== undefined && courtId !== null && String(courtId).trim() !== '') {
      parsedCourtId = Number(courtId);
      if (!Number.isInteger(parsedCourtId) || parsedCourtId <= 0) {
        throw new AppError(400, 'courtId phải là số nguyên dương');
      }
    }

    const day = date ?? getVietnamDateString(new Date());
    const [schedule, fieldList] = await Promise.all([
      fields.getScheduleMatrix(day, players),
      fields.listFields(),
    ]);
    const prices = new Map(fieldList.map((field) => [field.id, field.rates]));

    const timeSlots = [];
    for (let hour = schedule.openHour; hour < schedule.closeHour; hour++) {
      const startTime = formatHour(hour);
      const endTime = formatHour(hour + 1);
      timeSlots.push({
        id: 'slot-' + startTime.slice(0, 2),
        startHour: hour,
        startTime,
        endTime,
        label: startTime + ' - ' + endTime,
      });
    }

    const summary = { totalSlots: 0, available: 0, locked: 0, booked: 0 };
    const courts = schedule.fields
      .filter(
        (f) =>
          (parsedCourtId === null || f.id === parsedCourtId) &&
          (!sportType || String(sportType).toUpperCase() === 'FOOTBALL')
      )
      .map((field) => {
        const rates = prices.get(field.id);
        const slots = timeSlots.map((time, i) => {
          const pair = field.slots.slice(i * 2, i * 2 + 2);
          const states = pair.map((s) => s.state);
          // 0: FREE, 1: BOOKED, 3: IN_USE -> BOOKED; 2 (MAINTENANCE), 4 (PAST), 5 (HELD) -> LOCKED
          const status = states.every((state) => state === 0)
            ? 'AVAILABLE'
            : states.some((state) => state === 1 || state === 3)
              ? 'BOOKED'
              : 'LOCKED';
          summary.totalSlots++;
          summary[status.toLowerCase()]++;
          const price = getRateMeta(schedule.date, time.startHour, rates);
          return {
            slotId: time.id,
            startTime: time.startTime,
            endTime: time.endTime,
            label: time.label,
            price: price.ratePerHour,
            rateIndex: price.rateIndex,
            tier: price.tier,
            isGoldenHour: price.isGoldenHour,
            dayGroup: price.dayGroup,
            status,
            lockExpiresAt: null,
            lockedBy: null,
            bookingId: null,
          };
        });
        return {
          id: field.id,
          name: field.name,
          sportType: 'FOOTBALL',
          rates,
          pricePerHour: rates[0],
          slots,
        };
      });

    return { date: schedule.date, summary, timeSlots, courts };
  }

  async function lockSlot(requester, body = {}) {
    return bookings.createBooking(
      requester.id,
      normalizeLegacySlotPayload(body, 'QR_TRANSFER')
    );
  }

  async function bookSlot(requester, body = {}) {
    return bookings.createBooking(requester.id, normalizeLegacySlotPayload(body));
  }

  async function unlockSlot(requester, body = {}, headerRequestId = null) {
    const code = requireBookingCode(body);
    const existing = await bookings.getBookingByCode(code, requester);
    if (existing.status !== 'TEMP_LOCKED') {
      throw new AppError(409, 'Chỉ có thể mở khóa đơn đang tạm giữ chỗ (TEMP_LOCKED)');
    }
    return bookings.cancelBooking(code, requester, body, headerRequestId);
  }

  async function cancelSlot(requester, body = {}, headerRequestId = null) {
    const code = requireBookingCode(body);
    return bookings.cancelBooking(code, requester, body, headerRequestId);
  }

  return {
    getSchedule,
    lockSlot,
    bookSlot,
    unlockSlot,
    cancelSlot,
  };
}
