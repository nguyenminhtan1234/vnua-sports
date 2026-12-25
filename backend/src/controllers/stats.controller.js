import { statsService as defaultStatsService } from '../services/stats.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createStatsController(statsService = defaultStatsService) {
  async function getStats(req, res, next) {
    try {
      const data = await statsService.getStats({
        from: req.query.from,
        to: req.query.to,
        fieldId: req.query.fieldId,
        role: req.user.role,
      });
      return sendSuccess(res, 200, 'Lấy thống kê thành công', data);
    } catch (err) {
      return next(err);
    }
  }

  return {
    getStats,
  };
}

export const statsController = createStatsController();
