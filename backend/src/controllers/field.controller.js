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

  async function updateField(req, res, next) {
    try {
      const updated = await fieldService.updateField(req.params.id, req.body || {});
      return sendSuccess(res, 200, 'Cập nhật sân bóng thành công', updated);
    } catch (err) {
      return next(err);
    }
  }

  async function toggleMaintenance(req, res, next) {
    try {
      const updated = await fieldService.updateField(req.params.id, {
        maintenance: Boolean(req.body?.maintenance),
      });
      return sendSuccess(res, 200, 'Cập nhật trạng thái bảo trì thành công', updated);
    } catch (err) {
      return next(err);
    }
  }

  return {
    listFields,
    updateField,
    toggleMaintenance,
  };
}

export const fieldController = createFieldController();
