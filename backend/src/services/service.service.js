import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';

const MAX_SERVICE_PRICE = 100000000;

function mapServiceRow(row) {
  return {
    id: Number(row.id),
    name: row.name,
    price: Number(row.unit_price),
    isActive: Boolean(row.is_active),
  };
}

function validateServiceName(value) {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  if (!trimmed || trimmed.length > 100) {
    throw new AppError(400, 'Tên dịch vụ không hợp lệ (1–100 ký tự)');
  }
  return trimmed;
}

function validateServicePrice(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0 || num > MAX_SERVICE_PRICE) {
    throw new AppError(400, 'Đơn giá dịch vụ phải là số nguyên từ 0 đến 100.000.000đ');
  }
  return num;
}

export function createServiceService(db = { query: defaultQuery }) {
  async function listServices({ includeInactive = false } = {}) {
    const sqlText = includeInactive
      ? 'SELECT id, name, unit_price, is_active FROM dbo.services ORDER BY id ASC'
      : 'SELECT id, name, unit_price, is_active FROM dbo.services WHERE is_active = 1 ORDER BY id ASC';
    const res = await db.query(sqlText, []);
    return (res.rows || []).map(mapServiceRow);
  }

  async function createService(payload = {}) {
    const name = validateServiceName(payload.name);
    const rawPrice = payload.price !== undefined ? payload.price : payload.unitPrice;
    const price = validateServicePrice(rawPrice);

    const dup = await db.query('SELECT id FROM dbo.services WHERE name = @p1', [name]);
    if (dup.rows.length > 0) {
      throw new AppError(409, 'Tên dịch vụ đã tồn tại');
    }

    try {
      const inserted = await db.query(
        `INSERT INTO dbo.services (name, unit_price, is_active)
         OUTPUT INSERTED.id, INSERTED.name, INSERTED.unit_price, INSERTED.is_active
         VALUES (@p1, @p2, 1)`,
        [name, price]
      );
      return mapServiceRow(inserted.rows[0]);
    } catch (err) {
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên dịch vụ đã tồn tại');
      }
      throw err;
    }
  }

  async function updateService(idParam, payload = {}) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, 'ID dịch vụ không hợp lệ');
    }

    const currentRes = await db.query(
      'SELECT id, name, unit_price, is_active FROM dbo.services WHERE id = @p1',
      [id]
    );
    if (currentRes.rows.length === 0) {
      throw new AppError(404, 'Không tìm thấy dịch vụ');
    }
    const current = currentRes.rows[0];

    const nextName =
      payload.name !== undefined ? validateServiceName(payload.name) : current.name;

    const rawPrice = payload.price !== undefined ? payload.price : payload.unitPrice;
    const nextPrice =
      rawPrice !== undefined ? validateServicePrice(rawPrice) : Number(current.unit_price);

    let nextActive = Boolean(current.is_active);
    if (payload.isActive !== undefined) {
      if (typeof payload.isActive !== 'boolean') {
        throw new AppError(400, 'isActive phải là kiểu boolean');
      }
      nextActive = payload.isActive;
    }

    if (nextName !== current.name) {
      const dup = await db.query('SELECT id FROM dbo.services WHERE name = @p1 AND id <> @p2', [
        nextName,
        id,
      ]);
      if (dup.rows.length > 0) {
        throw new AppError(409, 'Tên dịch vụ đã tồn tại');
      }
    }

    try {
      const updated = await db.query(
        `UPDATE dbo.services
         SET name = @p2, unit_price = @p3, is_active = @p4
         OUTPUT INSERTED.id, INSERTED.name, INSERTED.unit_price, INSERTED.is_active
         WHERE id = @p1`,
        [id, nextName, nextPrice, nextActive ? 1 : 0]
      );
      return mapServiceRow(updated.rows[0]);
    } catch (err) {
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên dịch vụ đã tồn tại');
      }
      throw err;
    }
  }

  return {
    listServices,
    createService,
    updateService,
  };
}

export const serviceService = createServiceService();
