import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import { DEFAULT_FIELD_RATES } from './pricing.service.js';

const PLAYERS_TO_TYPE = {
  5: '5v5',
  7: '7v7',
  11: '11v11',
};

const TYPE_TO_PLAYERS = {
  '5v5': 5,
  '7v7': 7,
  '11v11': 11,
};

const DEFAULT_RATES_BY_PLAYERS = {
  5: [150000, 180000, 220000, 180000, 220000, 260000],
  7: [200000, 250000, 300000, 250000, 300000, 400000],
  11: [350000, 400000, 500000, 400000, 500000, 600000],
};

function resolveTypeAndPlayers({ type, players }) {
  if (players !== undefined && players !== null && players !== '') {
    const num = Number(players);
    if (!PLAYERS_TO_TYPE[num]) {
      throw new AppError(400, 'Loại sân (players) chỉ hỗ trợ 5, 7 hoặc 11 người');
    }
    return { players: num, type: PLAYERS_TO_TYPE[num] };
  }

  if (type !== undefined && type !== null && type !== '') {
    const normalized = String(type).trim().toLowerCase();
    if (!TYPE_TO_PLAYERS[normalized]) {
      throw new AppError(400, 'Loại sân (type) chỉ hỗ trợ 5v5, 7v7 hoặc 11v11');
    }
    return { players: TYPE_TO_PLAYERS[normalized], type: normalized };
  }

  return { players: 7, type: '7v7' };
}

function mapFieldRow(row) {
  const type = String(row.type || '7v7').toLowerCase();
  const players = TYPE_TO_PLAYERS[type] || 7;
  const status = String(row.status || 'AVAILABLE').toUpperCase();
  return {
    id: Number(row.id),
    name: row.name,
    type,
    players,
    address: 'Khu liên hợp thể thao VNUA',
    status,
    maintenance: status === 'MAINTENANCE',
    rates: DEFAULT_FIELD_RATES[row.id]
      ? [...DEFAULT_FIELD_RATES[row.id]]
      : [...(DEFAULT_RATES_BY_PLAYERS[players] || DEFAULT_RATES_BY_PLAYERS[7])],
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function createFieldService(db = { query: defaultQuery }) {
  async function listFields() {
    const res = await db.query(
      'SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC'
    );
    return (res.rows || []).map(mapFieldRow);
  }

  async function createField(payload = {}) {
    const name = typeof payload.name === 'string' ? payload.name.trim() : '';
    if (!name || name.length > 100) {
      throw new AppError(400, 'Tên sân không hợp lệ (1–100 ký tự)');
    }

    const { type } = resolveTypeAndPlayers(payload);
    const status = payload.maintenance ? 'MAINTENANCE' : 'AVAILABLE';

    const existing = await db.query('SELECT id FROM fields WHERE name = @p1', [name]);
    if (existing.rows.length > 0) {
      throw new AppError(409, 'Tên sân đã tồn tại');
    }

    try {
      const inserted = await db.query(
        `INSERT INTO fields (name, type, status, created_at, updated_at)
         OUTPUT INSERTED.id, INSERTED.name, INSERTED.type, INSERTED.status, INSERTED.created_at, INSERTED.updated_at
         VALUES (@p1, @p2, @p3, GETDATE(), GETDATE())`,
        [name, type, status]
      );
      return mapFieldRow(inserted.rows[0]);
    } catch (err) {
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
      throw err;
    }
  }

  async function updateField(idParam, payload = {}) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, 'ID sân không hợp lệ');
    }

    const currentRes = await db.query(
      'SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1',
      [id]
    );
    if (currentRes.rows.length === 0) {
      throw new AppError(404, 'Không tìm thấy sân bóng');
    }
    const current = currentRes.rows[0];

    let nextName = current.name;
    if (payload.name !== undefined) {
      const trimmed = typeof payload.name === 'string' ? payload.name.trim() : '';
      if (!trimmed || trimmed.length > 100) {
        throw new AppError(400, 'Tên sân không hợp lệ (1–100 ký tự)');
      }
      nextName = trimmed;
    }

    let nextType = current.type;
    if (payload.players !== undefined || payload.type !== undefined) {
      nextType = resolveTypeAndPlayers(payload).type;
    }

    let nextStatus = current.status;
    if (payload.maintenance !== undefined) {
      nextStatus = payload.maintenance ? 'MAINTENANCE' : 'AVAILABLE';
    } else if (payload.status !== undefined) {
      const s = String(payload.status).trim().toUpperCase();
      if (!['AVAILABLE', 'MAINTENANCE'].includes(s)) {
        throw new AppError(400, 'Trạng thái sân không hợp lệ');
      }
      nextStatus = s;
    }

    if (nextName !== current.name) {
      const dup = await db.query('SELECT id FROM fields WHERE name = @p1 AND id <> @p2', [
        nextName,
        id,
      ]);
      if (dup.rows.length > 0) {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
    }

    try {
      const updated = await db.query(
        `UPDATE fields
         SET name = @p2, type = @p3, status = @p4, updated_at = GETDATE()
         OUTPUT INSERTED.id, INSERTED.name, INSERTED.type, INSERTED.status, INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [id, nextName, nextType, nextStatus]
      );
      return mapFieldRow(updated.rows[0]);
    } catch (err) {
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
      throw err;
    }
  }

  return {
    listFields,
    createField,
    updateField,
  };
}

export const fieldService = createFieldService();
