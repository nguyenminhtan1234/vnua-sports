import { fieldService as defaultFieldService } from '../services/field.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export function createFieldController(fieldService = defaultFieldService) {
  async function listFields(_req, res, next) {
    try {
      const fields = await fieldService.listFields();
      return sendSuccess(res, 200, 'Lấy danh sách sân bóng thành công', fields);
    } catch (err) {
      return next(err);
    }
  }

  async function getScheduleMatrix(req, res, next) {
    try {
      const schedule = await fieldService.getScheduleMatrix(req.query.date, req.query.players);
      res.set('Cache-Control', 'no-store');
      return sendSuccess(res, 200, 'Lấy lịch sân thành công', schedule);
    } catch (err) {
      return next(err);
    }
  }

  async function updateField(req, res, next) {
    try {
      const updated = await fieldService.updateField(req.params.id, req.body || {}, req.user.id);
      return sendSuccess(res, 200, 'Cập nhật sân bóng thành công', updated);
    } catch (err) {
      return next(err);
    }
  }

  async function toggleMaintenance(req, res, next) {
    try {
      const updated = await fieldService.updateField(req.params.id, {
        maintenance: req.body?.maintenance ?? null,
      }, req.user.id);
      return sendSuccess(res, 200, 'Cập nhật trạng thái bảo trì thành công', updated);
    } catch (err) {
      return next(err);
    }
  }

  async function updateFieldRates(req, res, next) {
    try {
      const updatedField = await fieldService.updateFieldRates(req.params.id, req.body?.rates);
      return sendSuccess(res, 200, 'Cập nhật bảng giá sân thành công', updatedField);
    } catch (err) {
      return next(err);
    }
  }

  return {
    listFields,
    getScheduleMatrix,
    updateField,
    toggleMaintenance,
    updateFieldRates,
  };
}

export const fieldController = createFieldController();
