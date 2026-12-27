import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import { pricingService as defaultPricingService } from './pricing.service.js';
import { isPendingExpired } from '../utils/bookingTime.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLOTS_PER_DAY = 32; // 06:00 - 22:00 (16h * 2 slots/h)

const DAY_MS = 86400000;
const SLOT_MS = 1800000;

// Đánh số liên tục các ô 06:00–22:00 của cả kỳ. Bỏ qua thời gian ngoài giờ.
function slotBoundary(time, start, round) {
  const elapsed = time - start;
  const day = Math.floor(elapsed / DAY_MS);
  const localSlot = round((elapsed - day * DAY_MS) / SLOT_MS) - 12;
  return day * SLOTS_PER_DAY + Math.max(0, Math.min(SLOTS_PER_DAY, localSlot));
}

function countUnavailable(ranges) {
  let end = 0;
  let count = 0;
  for (const [a, b] of ranges.sort((x, y) => x[0] - y[0])) {
    count += Math.max(0, b - Math.max(a, end));
    end = Math.max(end, b);
  }
  return count;
}

function formatDateYmd(date) {
  return date.toISOString().slice(0, 10);
}

function parseAndValidateRange(fromParam, toParam) {
  // Chọn ngày mặc định theo giờ Việt Nam, kể cả trước 07:00.
  const today = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const defaultTo = formatDateYmd(today);
  const sevenDaysAgo = new Date(today.getTime() - 6 * 24 * 60 * 60 * 1000);
  const defaultFrom = formatDateYmd(sevenDaysAgo);

  const from = fromParam ? String(fromParam).trim() : defaultFrom;
  const to = toParam ? String(toParam).trim() : defaultTo;

  if (!DATE_REGEX.test(from) || !DATE_REGEX.test(to)) {
    throw new AppError(400, 'Tham số from/to phải có định dạng YYYY-MM-DD');
  }
  if (from > to) {
    throw new AppError(400, 'Ngày bắt đầu (from) phải nhỏ hơn hoặc bằng ngày kết thúc (to)');
  }

  const fromDate = new Date(`${from}T00:00:00Z`);
  const toDate = new Date(`${to}T00:00:00Z`);
  if (!Number.isFinite(+fromDate) || !Number.isFinite(+toDate) ||
      formatDateYmd(fromDate) !== from || formatDateYmd(toDate) !== to) {
    throw new AppError(400, 'Ngày thống kê không hợp lệ');
  }
  const days = Math.floor((toDate - fromDate) / (24 * 60 * 60 * 1000)) + 1;

  return { from, to, days };
}

async function estimateBookingRevenue(row, pricingService) {
  try {
    const quote = await pricingService.quote({
      fieldId: Number(row.field_id),
      date: row.booking_date,
      hour: Number(row.start_hour),
      minutes: Number(row.minutes),
      extras: [],
    });
    return Number(quote?.bill?.total || 0);
  } catch {
    return 0;
  }
}

export function createStatsService({
  db = { query: defaultQuery },
  pricingService = defaultPricingService,
  now = Date.now,
} = {}) {
  async function getStats({ from: fromParam, to: toParam, fieldId: fieldIdParam, role }) {
    if (role !== 'OWNER') {
      throw new AppError(403, 'Chỉ quản lý được xem thống kê');
    }
    const { from, to, days } = parseAndValidateRange(fromParam, toParam);

    let fieldId = null;
    if (fieldIdParam !== undefined && fieldIdParam !== null && fieldIdParam !== '') {
      fieldId = Number(fieldIdParam);
      if (!Number.isInteger(fieldId) || fieldId <= 0) {
        throw new AppError(400, 'fieldId không hợp lệ');
      }
    }

    const fieldsSql = fieldId
      ? 'SELECT id, name, type, status, created_at FROM fields WHERE id = @p1 ORDER BY id ASC'
      : 'SELECT id, name, type, status, created_at FROM fields ORDER BY id ASC';
    const fieldsRes = await db.query(fieldsSql, fieldId ? [fieldId] : []);
    const fields = fieldsRes.rows || [];

    const bookingsParams = [from, to];
    let bookingsSql = `
      SELECT id, field_id, booking_date, start_hour, minutes, status, total, paid, hold_expires_at
      FROM bookings
      WHERE booking_date >= @p1 AND booking_date <= @p2
    `;
    if (fieldId) {
      bookingsParams.push(fieldId);
      bookingsSql += ' AND field_id = @p3';
    }
    const bookingsRes = await db.query(bookingsSql, bookingsParams);
    const bookings = bookingsRes.rows || [];

    // occurred_at lưu UTC. Lấy từ 00:00 ngày đầu đến trước 00:00 ngày kế tiếp (giờ Việt Nam).
    // Tiền cọc và hoàn có thể phát sinh ngoài kỳ chơi, kể cả khi đơn đã hủy.
    const start = new Date(`${from}T00:00:00+07:00`);
    const end = new Date(`${to}T00:00:00+07:00`);
    end.setUTCDate(end.getUTCDate() + 1);
    const paymentsSql = `
      SELECT b.field_id,
             SUM(CASE WHEN p.kind = 'DEPOSIT' THEN p.amount ELSE 0 END) AS deposits,
             SUM(CASE WHEN p.kind = 'BALANCE' THEN p.amount ELSE 0 END) AS balances,
             SUM(CASE WHEN p.kind = 'REFUND' THEN p.amount ELSE 0 END) AS refunds
      FROM dbo.payments p
      JOIN dbo.bookings b ON b.id = p.booking_id
      WHERE p.status = 'SUCCESS' AND p.occurred_at >= @p1 AND p.occurred_at < @p2
        ${fieldId ? 'AND b.field_id = @p3' : ''}
      GROUP BY b.field_id`;
    const payments = await db.query(paymentsSql, fieldId ? [start, end, fieldId] : [start, end]);

    const maintenance = await db.query(
      `SELECT field_id, starts_at, ends_at FROM dbo.maintenance_windows
       WHERE starts_at < @p2 AND (ends_at IS NULL OR ends_at > @p1)
       ${fieldId ? 'AND field_id = @p3' : ''}`, fieldId ? [start, end, fieldId] : [start, end]);
    // Công suất chỉ bắt đầu từ ô 30 phút trọn vẹn đầu tiên sau khi sân được tạo.
    const fullCapacity = days * SLOTS_PER_DAY;
    const beforeOpening = new Map();
    for (const field of fields) {
      const created = field.created_at ? new Date(field.created_at).getTime() : start.getTime();
      const first = slotBoundary(Math.min(end.getTime(), Math.max(start.getTime(), created)), start, Math.ceil);
      beforeOpening.set(Number(field.id), first);
    }
    const blocked = new Map(fields.map(f => [Number(f.id), []]));
    for (const row of maintenance.rows) {
      const first = Math.max(start.getTime(), new Date(row.starts_at).getTime());
      const last = row.ends_at ? Math.min(end.getTime(), new Date(row.ends_at).getTime()) : end.getTime();
      const id = Number(row.field_id);
      const a = Math.max(beforeOpening.get(id), slotBoundary(first, start, Math.floor));
      const b = slotBoundary(last, start, Math.ceil);
      if (b > a) blocked.get(id).push([a, b]);
    }

    const byFieldMap = new Map();
    for (const f of fields) {
      byFieldMap.set(Number(f.id), {
        fieldId: Number(f.id),
        fieldName: f.name,
        totalBookings: 0,
        confirmedBookings: 0,
        pendingBookings: 0,
        beforeOpeningSlots: beforeOpening.get(Number(f.id)),
        tempLockedBookings: 0,
        cancelledBookings: 0,
        slotsBooked: 0,
        revenue: 0, // Giữ tên cũ cho các phiên bản FE trước.
        projectedRevenue: 0,
        outstandingAmount: 0,
        deposits: 0,
        balances: 0,
        refunds: 0,
        collectedRevenue: 0,
      });
    }

    for (const row of payments.rows) {
      const field = byFieldMap.get(Number(row.field_id));
      if (!field) continue;
      field.deposits = Number(row.deposits);
      field.balances = Number(row.balances);
      field.refunds = Number(row.refunds);
      field.collectedRevenue = field.deposits + field.balances - field.refunds;
    }

    const byStatus = {
      confirmed: 0,
      pending: 0,
      tempLocked: 0,
      cancelled: 0,
    };

    let totalSlotsBooked = 0;

    const confirmedStatuses = new Set([
      'CONFIRMED',
      'IN_USE',
      'COMPLETED',
      'PENDING_PAYMENT',
    ]);
    const cancelledStatuses = new Set(['CANCELLED', 'EXPIRED']);

    const currentTime = now();
    for (const b of bookings) {
      const fId = Number(b.field_id);
      const entry = byFieldMap.get(fId);
      const expiredQR = b.status === 'TEMP_LOCKED' && b.hold_expires_at &&
        new Date(b.hold_expires_at).getTime() <= currentTime;
      const status = expiredQR || isPendingExpired(b, currentTime) ? 'EXPIRED' : b.status;
      const slots = Math.max(1, Math.round(Number(b.minutes || 60) / 30));

      if (entry) entry.totalBookings += 1;

      if (confirmedStatuses.has(status)) {
        byStatus.confirmed += 1;
        totalSlotsBooked += slots;
        if (entry) {
          entry.confirmedBookings += 1;
          entry.slotsBooked += slots;
          // Các ô thuê trùng bảo trì vẫn tính là đã thuê.
          const ranges = blocked.get(fId);
          if (ranges.length) {
            const day = Date.parse(b.booking_date + 'T00:00:00+07:00');
            const first = slotBoundary(day + Number(b.start_hour) * 3600000, start, Math.floor);
            ranges.push([first, first + slots]);
          }
        }
      } else if (status === 'PENDING_CONFIRMATION') {
        byStatus.pending += 1;
        if (entry) entry.pendingBookings += 1;
      } else if (status === 'TEMP_LOCKED') {
        byStatus.tempLocked += 1;
        if (entry) entry.tempLockedBookings += 1;
      } else if (cancelledStatuses.has(status)) {
        byStatus.cancelled += 1;
        if (entry) entry.cancelledBookings += 1;
      }

      if (confirmedStatuses.has(status) || status === 'PENDING_CONFIRMATION') {
        const hasPersistedTotal =
          b.total !== null && b.total !== undefined && Number.isFinite(Number(b.total));
        const rev = hasPersistedTotal
          ? Number(b.total)
          : await estimateBookingRevenue(b, pricingService);
        if (entry) {
          entry.projectedRevenue += rev;
          entry.revenue = entry.projectedRevenue;
          // Còn phải thu của các đơn trong kỳ chơi, kể cả khi cọc ở kỳ trước.
          entry.outstandingAmount += Math.max(0, rev - Number(b.paid ?? 0));
        }
      }
    }

    let totalCapacitySlots = 0;
    for (const field of byFieldMap.values()) {
      const unavailable = countUnavailable(blocked.get(field.fieldId));
      field.maintenanceSlots = Math.max(0, unavailable - field.slotsBooked);
      field.capacitySlots = fullCapacity - field.beforeOpeningSlots - field.maintenanceSlots;
      totalCapacitySlots += field.capacitySlots;
    }
    const occupancyRate =
      totalCapacitySlots > 0 ? Number(((totalSlotsBooked / totalCapacitySlots) * 100).toFixed(1)) : 0;

    const byField = Array.from(byFieldMap.values());
    const sum = (key) => byField.reduce((total, field) => total + field[key], 0);
    const projectedRevenue = sum('projectedRevenue');
    const summary = {
      totalBookings: bookings.length,
      confirmedBookings: byStatus.confirmed,
      pendingBookings: byStatus.pending,
      beforeOpeningSlots: sum('beforeOpeningSlots'),
      tempLockedBookings: byStatus.tempLocked,
      cancelledBookings: byStatus.cancelled,
      totalSlotsBooked,
      totalCapacitySlots,
      maintenanceSlots: sum('maintenanceSlots'),
      occupancyRate,
      totalRevenue: projectedRevenue,
      projectedRevenue,
      outstandingAmount: sum('outstandingAmount'),
      deposits: sum('deposits'),
      balances: sum('balances'),
      refunds: sum('refunds'),
      collectedRevenue: sum('collectedRevenue'),
    };

    return {
      range: { from, to, days, fieldId },
      role,
      summary,
      byStatus,
      byField,
    };
  }

  return {
    getStats,
  };
}

export const statsService = createStatsService();
