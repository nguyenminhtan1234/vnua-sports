import { getPool, query as defaultQuery, sql } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import { DEFAULT_FIELD_RATES, validateFieldRates } from './pricing.service.js';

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
  11:[350000, 400000, 500000, 400000, 500000, 600000],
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

function getFallbackRates(fieldId, players) {
  if (DEFAULT_FIELD_RATES[fieldId]) {
    return [...DEFAULT_FIELD_RATES[fieldId]];
  }
  return [...(DEFAULT_RATES_BY_PLAYERS[players] || DEFAULT_RATES_BY_PLAYERS[7])];
}

function mapFieldRow(row, dbRates = null) {
  const type = String(row.type || '7v7').toLowerCase();
  const players = TYPE_TO_PLAYERS[type] || 7;
  const status = String(row.status || 'AVAILABLE').toUpperCase();
  const rates =
    Array.isArray(dbRates) && dbRates.length === 6 ? [...dbRates] : getFallbackRates(Number(row.id), players);

  return {
    id: Number(row.id),
    name: row.name,
    type,
    players,
    address: 'Khu liên hợp thể thao VNUA',
    status,
    maintenance: status === 'MAINTENANCE',
    rates,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function createFieldSqlServerTx() {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  return {
    async begin() {
      await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    },
    async query(text, params = []) {
      return defaultQuery(text, params, tx);
    },
    async commit() {
      await tx.commit();
    },
    async rollback() {
      await tx.rollback();
    },
    release() {},
  };
}

export function createFieldService(db = { query: defaultQuery }, txFactory = createFieldSqlServerTx) {
  async function loadFieldRatesMap(executor, fieldId = null) {
    const sqlText = fieldId
      ? 'SELECT field_id, rate_index, price_per_hour FROM dbo.field_rates WHERE field_id = @p1 ORDER BY field_id ASC, rate_index ASC'
      : 'SELECT field_id, rate_index, price_per_hour FROM dbo.field_rates ORDER BY field_id ASC, rate_index ASC';
    const res = await executor.query(sqlText, fieldId ? [fieldId] : []);

    const byField = new Map();
    for (const row of res.rows || []) {
      const fId = Number(row.field_id);
      const idx = Number(row.rate_index);
      if (!byField.has(fId)) byField.set(fId, Array(6).fill(null));
      if (idx >= 0 && idx < 6) {
        byField.get(fId)[idx] = Number(row.price_per_hour);
      }
    }

    const completeMap = new Map();
    for (const [fId, arr] of byField.entries()) {
      if (arr.every((v) => Number.isInteger(v) && v > 0)) {
        completeMap.set(fId, arr);
      }
    }
    return completeMap;
  }

  async function listFields() {
    const res = await db.query(
      'SELECT id, name, type, status, created_at, updated_at FROM fields ORDER BY id ASC'
    );
    const ratesMap = await loadFieldRatesMap(db);
    return (res.rows || []).map((row) => mapFieldRow(row, ratesMap.get(Number(row.id)) || null));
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
      const ratesMap = await loadFieldRatesMap(db, id);
      return mapFieldRow(updated.rows[0], ratesMap.get(id) || null);
    } catch (err) {
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
      throw err;
    }
  }

  async function updateFieldRates(idParam, rates) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, 'ID sân không hợp lệ');
    }

    const validatedRates = validateFieldRates(rates);
    const tx = await txFactory();

    try {
      await tx.begin();

      const fieldRes = await tx.query(
        'SELECT id, name, type, status, created_at, updated_at FROM fields WHERE id = @p1',
        [id]
      );
      if (fieldRes.rows.length === 0) {
        throw new AppError(404, 'Không tìm thấy sân bóng');
      }

      for (let rateIndex = 0; rateIndex < 6; rateIndex += 1) {
        const pricePerHour = validatedRates[rateIndex];
        await tx.query(
          `UPDATE dbo.field_rates
           SET price_per_hour = @p3
           WHERE field_id = @p1 AND rate_index = @p2;
           IF @@ROWCOUNT = 0
             INSERT INTO dbo.field_rates (field_id, rate_index, price_per_hour)
             VALUES (@p1, @p2, @p3);`,
          [id, rateIndex, pricePerHour]
        );
      }

      await tx.commit();

      const ratesMap = await loadFieldRatesMap(db, id);
      return mapFieldRow(fieldRes.rows[0], ratesMap.get(id) || validatedRates);
    } catch (err) {
      await tx.rollback().catch(() => {});
      throw err;
    } finally {
      tx.release?.();
    }
  }

  return {
    listFields,
    updateField,
    updateFieldRates,
  };
}

export const fieldService = createFieldService();
