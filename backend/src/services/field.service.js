import { getPool, query as defaultQuery, sql } from '../config/db.js';
import { getBookingTimeBoundsUtc, getVietnamDateString } from '../utils/bookingTime.js';
import { AppError } from '../utils/apiResponse.js';
import {
  CLOSE_HOUR, defaultRatesForType, HOUR_STEP, OPEN_HOUR,
  formatHour, parsePlayDate, validateFieldRates,
} from './pricing.service.js';

const SLOT = { FREE: 0, BOOKED: 1, MAINTENANCE: 2, IN_USE: 3, PAST: 4, HELD: 5 };
const SLOT_LABELS = ['Còn trống', 'Đã đặt', 'Bảo trì', 'Đang sử dụng', 'Đã qua', 'Tạm giữ'];
const SLOT_COUNT = (CLOSE_HOUR - OPEN_HOUR) / HOUR_STEP;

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

function mapFieldRow(row, dbRates = null) {
  const type = String(row.type || '7v7').toLowerCase();
  const players = TYPE_TO_PLAYERS[type] || 7;
  const status = String(row.status || 'AVAILABLE').toUpperCase();
  const rates =
    Array.isArray(dbRates) && dbRates.length === 6 ? [...dbRates] : defaultRatesForType(type);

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

function slotState(booking, maintenance, startTime, now) {
  // Trạng thái đơn quyết định khi nhận/trả sân. Worker có thể chưa dọn ô QR vừa hết hạn.
  if (booking?.booking_status === 'IN_USE') return SLOT.IN_USE;
  if (startTime + HOUR_STEP * 3600000 <= now) return SLOT.PAST;
  if (booking?.booking_status === 'TEMP_LOCKED') {
    if (!booking.hold_expires_at || new Date(booking.hold_expires_at).getTime() > now) return SLOT.HELD;
  } else if (booking && !['CANCELLED', 'EXPIRED'].includes(booking.booking_status)) {
    // Giữ phần còn lại của khung đã thuê nếu trả sân sớm, cùng quy tắc với API tạo đơn.
    return SLOT.BOOKED;
  }
  if (maintenance) return SLOT.MAINTENANCE;
  return startTime < Math.floor(now / 60000) * 60000 ? SLOT.PAST : SLOT.FREE;
}

export function createFieldService(db = { query: defaultQuery }, txFactory = createFieldSqlServerTx, now = Date.now) {
  async function getScheduleMatrix(dateParam, players) {
    if (typeof dateParam !== 'string') throw new AppError(400, 'Cần chọn một ngày xem lịch');
    const { date } = parsePlayDate(dateParam);
    if (players !== undefined && (typeof players !== 'string' || !['5', '7', '11'].includes(players))) {
      throw new AppError(400, 'Loại sân chỉ hỗ trợ 5, 7 hoặc 11 người');
    }

    // Giữ cả sân chưa có đơn. Chỉ đọc thông tin cần để hiển thị lịch công khai.
    const { rows } = await db.query(
      `SELECT f.id, f.name, f.type, f.status, s.slot_index,
              b.status AS booking_status, b.hold_expires_at,
              active.booking_date AS active_date, active.start_hour AS active_hour, active.minutes AS active_minutes
       FROM dbo.fields f
       OUTER APPLY (
         SELECT TOP 1 booking_date, start_hour, minutes FROM dbo.bookings
         WHERE field_id = f.id AND status = 'IN_USE' ORDER BY id
       ) active
       LEFT JOIN dbo.booking_slots s ON s.field_id = f.id AND s.booking_date = @p1
       LEFT JOIN dbo.bookings b ON b.id = s.booking_id
       ${players ? 'WHERE f.type = @p2' : ''}
       ORDER BY f.id, s.slot_index`,
      players ? [date, PLAYERS_TO_TYPE[players]] : [date]
    );

    const currentTime = now();
    const today = getVietnamDateString(new Date(currentTime));
    const byField = new Map();
    for (const row of rows) {
      if (!byField.has(row.id)) {
        const overdue = date === today && row.active_date &&
          getBookingTimeBoundsUtc(row.active_date, row.active_hour, row.active_minutes).endUtcMs <= currentTime;
        byField.set(row.id, {
          ...(overdue ? { overdue: true } : {}),
          id: row.id, name: row.name, players: TYPE_TO_PLAYERS[row.type] || 7,
          maintenance: row.status === 'MAINTENANCE', bookings: new Map(),
        });
      }
      if (row.slot_index != null) byField.get(row.id).bookings.set(row.slot_index, row);
    }

    const midnight = Date.parse(date + 'T00:00:00+07:00');
    const fields = Array.from(byField.values(), ({ bookings, ...field }) => {
      const slots = Array.from({ length: SLOT_COUNT }, (_, index) => {
        const hour = OPEN_HOUR + index * HOUR_STEP;
        const startTime = midnight + hour * 3600000;
        const overrun = field.overdue && startTime <= currentTime && currentTime < startTime + HOUR_STEP * 3600000;
        const state = overrun ? SLOT.IN_USE : slotState(bookings.get(index), field.maintenance, startTime, currentTime);
        const timeRange = formatHour(hour) + ' – ' + formatHour(hour + HOUR_STEP);
        return { hour, timeRange, state, stateLabel: SLOT_LABELS[state] };
      });
      return { ...field, slots };
    });

    return { date, openHour: OPEN_HOUR, closeHour: CLOSE_HOUR, hourStep: HOUR_STEP, fields };
  }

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

  async function updateField(idParam, payload = {}, ownerId) {
    const id = Number(idParam);
    if (!Number.isInteger(id) || id <= 0) {
      throw new AppError(400, 'ID sân không hợp lệ');
    }

    const tx = await txFactory();
    try {
      await tx.begin();
      const updated = await saveField(tx, id, payload, ownerId);
      await tx.commit();
      return updated;
    } catch (err) {
      await tx.rollback().catch(() => {});
      if (err?.number === 2627 || err?.number === 2601 || err?.code === 'P2002') {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
      throw err;
    } finally {
      tx.release?.();
    }
  }

  async function saveField(tx, id, payload, ownerId) {
    const currentRes = await tx.query(
      'SELECT id, name, type, status, created_at, updated_at FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1',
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
      if (typeof payload.maintenance !== 'boolean') throw new AppError(400, 'Trạng thái bảo trì không hợp lệ');
      nextStatus = payload.maintenance ? 'MAINTENANCE' : 'AVAILABLE';
    } else if (payload.status !== undefined) {
      const s = String(payload.status).trim().toUpperCase();
      if (!['AVAILABLE', 'MAINTENANCE'].includes(s)) {
        throw new AppError(400, 'Trạng thái sân không hợp lệ');
      }
      nextStatus = s;
    }

    if (nextName !== current.name) {
      const dup = await tx.query('SELECT id FROM fields WHERE name = @p1 AND id <> @p2', [
        nextName,
        id,
      ]);
      if (dup.rows.length > 0) {
        throw new AppError(409, 'Tên sân đã tồn tại');
      }
    }

    if (nextStatus !== current.status) {
      if (nextStatus === 'MAINTENANCE') {
        const active = await tx.query("SELECT TOP 1 id FROM bookings WHERE field_id = @p1 AND status = 'IN_USE'", [id]);
        if (active.rows.length) throw new AppError(409, 'Hãy trả sân đang sử dụng trước khi bật bảo trì');
        await tx.query(
          'INSERT INTO dbo.maintenance_windows (field_id, starts_at, created_by) VALUES (@p1, SYSUTCDATETIME(), @p2)',
          [id, ownerId]
        );
      } else {
        await tx.query(
          `UPDATE dbo.maintenance_windows
           SET ends_at = CASE WHEN starts_at >= SYSUTCDATETIME() THEN DATEADD(millisecond, 1, starts_at)
                              ELSE SYSUTCDATETIME() END
           WHERE field_id = @p1 AND ends_at IS NULL`, [id]);
      }
    }

    const updated = await tx.query(
      `UPDATE fields
       SET name = @p2, type = @p3, status = @p4, updated_at = GETDATE()
       OUTPUT INSERTED.id, INSERTED.name, INSERTED.type, INSERTED.status, INSERTED.created_at, INSERTED.updated_at
       WHERE id = @p1`,
      [id, nextName, nextType, nextStatus]
    );
    const ratesMap = await loadFieldRatesMap(tx, id);
    return mapFieldRow(updated.rows[0], ratesMap.get(id) || null);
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
    getScheduleMatrix,
    updateField,
    updateFieldRates,
  };
}

export const fieldService = createFieldService();
