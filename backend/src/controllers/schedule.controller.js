import { sendSuccess } from '../utils/apiResponse.js';

export function createScheduleController(scheduleService) {
  return {
    getSchedule(req, res, next) {
      try {
        const { date, courtId, sportType } = req.query;
        const data = scheduleService.getSchedule({ date, courtId, sportType });
        return sendSuccess(res, 200, 'Lấy lịch sân thành công', data);
      } catch (err) {
        return next(err);
      }
    },

    lockSlot(req, res, next) {
      try {
        const { date, courtId, slotId, ttlSeconds } = req.body || {};
        const userId = req.user?.id ?? req.user?.userId ?? req.user?.sub ?? null;
        const data = scheduleService.lockSlot({
          date,
          courtId,
          slotId,
          ttlSeconds,
          userId,
        });
        return sendSuccess(res, 200, 'Tạm khóa khung giờ thành công', data);
      } catch (err) {
        return next(err);
      }
    },

    unlockSlot(req, res, next) {
      try {
        const { date, courtId, slotId } = req.body || {};
        const userId = req.user?.id ?? req.user?.userId ?? req.user?.sub ?? null;
        const data = scheduleService.unlockSlot({
          date,
          courtId,
          slotId,
          userId,
        });
        return sendSuccess(res, 200, 'Mở khóa khung giờ thành công', data);
      } catch (err) {
        return next(err);
      }
    },

    bookSlot(req, res, next) {
      try {
        const { date, courtId, slotId } = req.body || {};
        const userId = req.user?.id ?? req.user?.userId ?? req.user?.sub ?? null;
        const data = scheduleService.bookSlot({
          date,
          courtId,
          slotId,
          userId,
        });
        return sendSuccess(res, 201, 'Đặt sân thành công', data);
      } catch (err) {
        return next(err);
      }
    },

    cancelBooking(req, res, next) {
      try {
        const { date, courtId, slotId } = req.body || {};
        const data = scheduleService.cancelBooking({
          date,
          courtId,
          slotId,
        });
        return sendSuccess(res, 200, 'Hủy đặt sân thành công', data);
      } catch (err) {
        return next(err);
      }
    },
  };
}
