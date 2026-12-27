import { sendError, sendSuccess } from '../utils/apiResponse.js';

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

  function retiredAction(_req, res) {
    return sendError(res, 410, 'Đã ngừng thao tác lịch mẫu. Dùng /api/bookings để giữ, đặt hoặc hủy sân.');
  }

  return { getSchedule, retiredAction };
}
