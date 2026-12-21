import { AppError } from '../utils/apiResponse.js';

export const SLOT_STATUS = Object.freeze({
  AVAILABLE: 'AVAILABLE',
  LOCKED: 'LOCKED',
  BOOKED: 'BOOKED',
});

const DEFAULT_COURTS = [
  { id: 1, name: 'Sân Cầu Lông 1', sportType: 'BADMINTON', pricePerHour: 80000 },
  { id: 2, name: 'Sân Cầu Lông 2', sportType: 'BADMINTON', pricePerHour: 80000 },
  { id: 3, name: 'Sân Bóng Đá Mini 1', sportType: 'FOOTBALL', pricePerHour: 300000 },
];

const DEFAULT_TIME_SLOTS = Array.from({ length: 16 }, (_, idx) => {
  const startHour = 6 + idx;
  const endHour = startHour + 1;
  const pad = (n) => String(n).padStart(2, '0');
  const startTime = `${pad(startHour)}:00`;
  const endTime = `${pad(endHour)}:00`;
  return {
    id: `slot-${pad(startHour)}`,
    startTime,
    endTime,
    label: `${startTime} - ${endTime}`,
  };
});

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const DEFAULT_LOCK_TTL_SECONDS = 300;

function formatToday(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function makeSlotKey(date, courtId, slotId) {
  return `${date}:${courtId}:${slotId}`;
}

export function createScheduleService({
  courts = DEFAULT_COURTS,
  timeSlots = DEFAULT_TIME_SLOTS,
  now = () => Date.now(),
} = {}) {
  // Lưu trạng thái khóa tạm và đặt sân theo key `${date}:${courtId}:${slotId}`
  const slotStates = new Map();
  let nextBookingSeq = 1;

  function resolveEffectiveState(key, currentMs) {
    const state = slotStates.get(key);
    if (!state) {
      return { status: SLOT_STATUS.AVAILABLE, lockExpiresAt: null, lockedBy: null, bookingId: null, bookedBy: null };
    }
    if (state.status === SLOT_STATUS.LOCKED && state.lockExpiresAtMs <= currentMs) {
      slotStates.delete(key);
      return { status: SLOT_STATUS.AVAILABLE, lockExpiresAt: null, lockedBy: null, bookingId: null, bookedBy: null };
    }
    return {
      status: state.status,
      lockExpiresAt: state.lockExpiresAtMs ? new Date(state.lockExpiresAtMs).toISOString() : null,
      lockedBy: state.lockedBy ?? null,
      bookingId: state.bookingId ?? null,
      bookedBy: state.bookedBy ?? null,
    };
  }

  function validateTarget(date, courtId, slotId) {
    if (!date || !DATE_REGEX.test(date)) {
      throw new AppError(400, 'Ngày không hợp lệ, định dạng yêu cầu YYYY-MM-DD');
    }
    const parsedCourtId = Number(courtId);
    const court = courts.find((c) => c.id === parsedCourtId);
    if (!court) {
      throw new AppError(404, 'Không tìm thấy sân');
    }
    const timeSlot = timeSlots.find((t) => t.id === slotId);
    if (!timeSlot) {
      throw new AppError(404, 'Không tìm thấy khung giờ');
    }
    return { court, timeSlot };
  }

  return {
    getSchedule({ date, courtId, sportType } = {}) {
      const currentMs = now();
      const targetDate = date || formatToday(currentMs);
      if (!DATE_REGEX.test(targetDate)) {
        throw new AppError(400, 'Ngày không hợp lệ, định dạng yêu cầu YYYY-MM-DD');
      }

      let filteredCourts = courts;
      if (courtId !== undefined && courtId !== null && courtId !== '') {
        const parsedCourtId = Number(courtId);
        filteredCourts = filteredCourts.filter((c) => c.id === parsedCourtId);
      }
      if (sportType) {
        const normalizedSport = String(sportType).toUpperCase();
        filteredCourts = filteredCourts.filter((c) => c.sportType === normalizedSport);
      }

      const summary = {
        totalSlots: 0,
        available: 0,
        locked: 0,
        booked: 0,
      };

      const courtSchedules = filteredCourts.map((court) => {
        const slots = timeSlots.map((ts) => {
          const key = makeSlotKey(targetDate, court.id, ts.id);
          const state = resolveEffectiveState(key, currentMs);

          summary.totalSlots += 1;
          if (state.status === SLOT_STATUS.AVAILABLE) summary.available += 1;
          else if (state.status === SLOT_STATUS.LOCKED) summary.locked += 1;
          else if (state.status === SLOT_STATUS.BOOKED) summary.booked += 1;

          return {
            slotId: ts.id,
            startTime: ts.startTime,
            endTime: ts.endTime,
            label: ts.label,
            price: court.pricePerHour,
            status: state.status,
            lockExpiresAt: state.lockExpiresAt,
            lockedBy: state.lockedBy,
            bookingId: state.bookingId,
          };
        });

        return {
          id: court.id,
          name: court.name,
          sportType: court.sportType,
          pricePerHour: court.pricePerHour,
          slots,
        };
      });

      return {
        date: targetDate,
        summary,
        timeSlots,
        courts: courtSchedules,
      };
    },

    lockSlot({ date, courtId, slotId, userId, ttlSeconds = DEFAULT_LOCK_TTL_SECONDS }) {
      const { court, timeSlot } = validateTarget(date, courtId, slotId);
      const currentMs = now();
      const key = makeSlotKey(date, court.id, timeSlot.id);
      const current = resolveEffectiveState(key, currentMs);

      if (current.status === SLOT_STATUS.BOOKED) {
        throw new AppError(409, 'Khung giờ đã được đặt');
      }
      if (current.status === SLOT_STATUS.LOCKED) {
        throw new AppError(409, 'Khung giờ đang được tạm khóa');
      }

      const ttlMs = Math.max(1, Number(ttlSeconds) || DEFAULT_LOCK_TTL_SECONDS) * 1000;
      const lockExpiresAtMs = currentMs + ttlMs;

      slotStates.set(key, {
        status: SLOT_STATUS.LOCKED,
        lockExpiresAtMs,
        lockedBy: userId ?? null,
        bookingId: null,
        bookedBy: null,
      });

      return {
        date,
        courtId: court.id,
        slotId: timeSlot.id,
        status: SLOT_STATUS.LOCKED,
        lockExpiresAt: new Date(lockExpiresAtMs).toISOString(),
        lockedBy: userId ?? null,
      };
    },

    unlockSlot({ date, courtId, slotId, userId }) {
      const { court, timeSlot } = validateTarget(date, courtId, slotId);
      const currentMs = now();
      const key = makeSlotKey(date, court.id, timeSlot.id);
      const current = resolveEffectiveState(key, currentMs);

      if (current.status === SLOT_STATUS.BOOKED) {
        throw new AppError(409, 'Không thể mở khóa khung giờ đã đặt');
      }
      if (current.status === SLOT_STATUS.LOCKED && current.lockedBy && userId && current.lockedBy !== userId) {
        throw new AppError(403, 'Bạn không có quyền mở khóa khung giờ này');
      }

      slotStates.delete(key);

      return {
        date,
        courtId: court.id,
        slotId: timeSlot.id,
        status: SLOT_STATUS.AVAILABLE,
      };
    },

    bookSlot({ date, courtId, slotId, userId }) {
      const { court, timeSlot } = validateTarget(date, courtId, slotId);
      const currentMs = now();
      const key = makeSlotKey(date, court.id, timeSlot.id);
      const current = resolveEffectiveState(key, currentMs);

      if (current.status === SLOT_STATUS.BOOKED) {
        throw new AppError(409, 'Khung giờ đã được đặt');
      }
      if (current.status === SLOT_STATUS.LOCKED && current.lockedBy !== (userId ?? null)) {
        throw new AppError(409, 'Khung giờ đang được người khác tạm khóa');
      }

      const bookingId = `BK-${nextBookingSeq++}`;
      slotStates.set(key, {
        status: SLOT_STATUS.BOOKED,
        lockExpiresAtMs: null,
        lockedBy: null,
        bookingId,
        bookedBy: userId ?? null,
      });

      return {
        date,
        courtId: court.id,
        slotId: timeSlot.id,
        status: SLOT_STATUS.BOOKED,
        bookingId,
      };
    },

    cancelBooking({ date, courtId, slotId }) {
      const { court, timeSlot } = validateTarget(date, courtId, slotId);
      const currentMs = now();
      const key = makeSlotKey(date, court.id, timeSlot.id);
      const current = resolveEffectiveState(key, currentMs);

      if (current.status !== SLOT_STATUS.BOOKED) {
        throw new AppError(409, 'Khung giờ chưa được đặt');
      }

      slotStates.delete(key);

      return {
        date,
        courtId: court.id,
        slotId: timeSlot.id,
        status: SLOT_STATUS.AVAILABLE,
      };
    },
  };
}
