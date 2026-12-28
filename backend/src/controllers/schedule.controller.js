import { sendSuccess } from '../utils/apiResponse.js';

export function createScheduleController(scheduleService) {
  async function getSchedule(req, res, next) {
    try {
      const data = await scheduleService.getSchedule(req.query);
      res.set('Cache-Control', 'no-store');
      return sendSuccess(res, 200, 'Lấy lịch sân thành công', data);
    } catch (err) {
      return next(err);
    }
  }

  async function lockSlot(req, res, next) {
    try {
      const booking = await scheduleService.lockSlot(req.user, req.body || {});
      return sendSuccess(res, 201, 'Giữ chỗ tạm thời thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function bookSlot(req, res, next) {
    try {
      const booking = await scheduleService.bookSlot(req.user, req.body || {});
      return sendSuccess(res, 201, 'Đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function unlockSlot(req, res, next) {
    try {
      const requestId = req.get('Idempotency-Key') ?? req.body?.requestId;
      const booking = await scheduleService.unlockSlot(req.user, req.body || {}, requestId);
      return sendSuccess(res, 200, 'Mở khóa giữ chỗ thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  async function cancelSlot(req, res, next) {
    try {
      const requestId = req.get('Idempotency-Key') ?? req.body?.requestId;
      const booking = await scheduleService.cancelSlot(req.user, req.body || {}, requestId);
      return sendSuccess(res, 200, 'Hủy đặt sân thành công', booking);
    } catch (err) {
      return next(err);
    }
  }

  return {
    getSchedule,
    lockSlot,
    bookSlot,
    unlockSlot,
    cancelSlot,
  };
}
