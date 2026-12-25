import { Router } from 'express';
import { pricingService as defaultPricingService } from '../services/pricing.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createPricingRouter(pricingService = defaultPricingService) {
  const router = Router();

  router.get('/quote', async (req, res, next) => {
    try {
      const { fieldId, date, bookingDate, hour, minutes } = req.query;
      const quote = await pricingService.quote({
        fieldId,
        date: date || bookingDate,
        hour,
        minutes,
      });
      return sendSuccess(res, 200, 'Tính giá đặt sân thành công', quote);
    } catch (err) {
      return next(err);
    }
  });

  return router;
}
