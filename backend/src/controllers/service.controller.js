import { serviceService as defaultServiceService } from '../services/service.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createServiceController(serviceService = defaultServiceService) {
  async function listServices(req, res, next) {
    try {
      const includeInactive =
        req.user?.role === 'OWNER' && req.query?.includeInactive === 'true';
      const services = await serviceService.listServices({ includeInactive });
      return sendSuccess(res, 200, 'Lấy danh sách dịch vụ thành công', services);
    } catch (err) {
      return next(err);
    }
  }

  async function createService(req, res, next) {
    try {
      const created = await serviceService.createService(req.body || {});
      return sendSuccess(res, 201, 'Thêm dịch vụ thành công', created);
    } catch (err) {
      return next(err);
    }
  }

  async function updateService(req, res, next) {
    try {
      const updated = await serviceService.updateService(req.params.id, req.body || {});
      return sendSuccess(res, 200, 'Cập nhật dịch vụ thành công', updated);
    } catch (err) {
      return next(err);
    }
  }

  return {
    listServices,
    createService,
    updateService,
  };
}

export const serviceController = createServiceController();
