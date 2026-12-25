import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import { pricingService as defaultPricingService } from './pricing.service.js';

const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const SLOTS_PER_DAY = 32; // 06:00 - 22:00 (16h * 2 slots/h)

function formatDateYmd(date) {
  return date.toISOString().slice(0, 10);
}

function parseAndValidateRange(fromParam, toParam) {
  const today = new Date();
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
} = {}) {
  async function getStats({ from: fromParam, to: toParam, fieldId: fieldIdParam, role }) {
    const { from, to, days } = parseAndValidateRange(fromParam, toParam);

    let fieldId = null;
    if (fieldIdParam !== undefined && fieldIdParam !== null && fieldIdParam !== '') {
      fieldId = Number(fieldIdParam);
      if (!Number.isInteger(fieldId) || fieldId <= 0) {
        throw new AppError(400, 'fieldId không hợp lệ');
      }
    }

    const fieldsSql = fieldId
      ? 'SELECT id, name, type, status FROM fields WHERE id = @p1 ORDER BY id ASC'
      : 'SELECT id, name, type, status FROM fields ORDER BY id ASC';
    const fieldsRes = await db.query(fieldsSql, fieldId ? [fieldId] : []);
    const fields = fieldsRes.rows || [];

    const bookingsParams = [from, to];
    let bookingsSql = `
      SELECT id, field_id, booking_date, start_hour, minutes, status
      FROM bookings
      WHERE booking_date >= @p1 AND booking_date <= @p2
    `;
    if (fieldId) {
      bookingsParams.push(fieldId);
      bookingsSql += ' AND field_id = @p3';
    }
    const bookingsRes = await db.query(bookingsSql, bookingsParams);
    const bookings = bookingsRes.rows || [];

    const byFieldMap = new Map();
    for (const f of fields) {
      byFieldMap.set(Number(f.id), {
        fieldId: Number(f.id),
        fieldName: f.name,
        totalBookings: 0,
        confirmedBookings: 0,
        tempLockedBookings: 0,
        cancelledBookings: 0,
        slotsBooked: 0,
        revenue: 0,
      });
    }

    const byStatus = {
      confirmed: 0,
      tempLocked: 0,
      cancelled: 0,
    };

    let totalRevenue = 0;
    let totalSlotsBooked = 0;

    const confirmedStatuses = new Set(['CONFIRMED', 'IN_USE', 'COMPLETED', 'PENDING_CONFIRMATION']);
    const cancelledStatuses = new Set(['CANCELLED', 'EXPIRED']);

    for (const b of bookings) {
      const fId = Number(b.field_id);
      const entry = byFieldMap.get(fId);
      const status = String(b.status || '').toUpperCase();
      const slots = Math.max(1, Math.round(Number(b.minutes || 60) / 30));

      if (entry) entry.totalBookings += 1;

      if (confirmedStatuses.has(status)) {
        byStatus.confirmed += 1;
        totalSlotsBooked += slots;
        const rev = await estimateBookingRevenue(b, pricingService);
        totalRevenue += rev;
        if (entry) {
          entry.confirmedBookings += 1;
          entry.slotsBooked += slots;
          entry.revenue += rev;
        }
      } else if (status === 'TEMP_LOCKED') {
        byStatus.tempLocked += 1;
        if (entry) entry.tempLockedBookings += 1;
      } else if (cancelledStatuses.has(status)) {
        byStatus.cancelled += 1;
        if (entry) entry.cancelledBookings += 1;
      }
    }

    const totalCapacitySlots = fields.length * days * SLOTS_PER_DAY;
    const occupancyRate =
      totalCapacitySlots > 0 ? Number(((totalSlotsBooked / totalCapacitySlots) * 100).toFixed(1)) : 0;

    const isOwner = String(role || '').toUpperCase() === 'OWNER';

    const byField = Array.from(byFieldMap.values()).map((item) => {
      const base = {
        fieldId: item.fieldId,
        fieldName: item.fieldName,
        totalBookings: item.totalBookings,
        confirmedBookings: item.confirmedBookings,
        tempLockedBookings: item.tempLockedBookings,
        cancelledBookings: item.cancelledBookings,
        slotsBooked: item.slotsBooked,
      };
      if (isOwner) {
        base.revenue = item.revenue;
      }
      return base;
    });

    const summary = {
      totalBookings: bookings.length,
      confirmedBookings: byStatus.confirmed,
      tempLockedBookings: byStatus.tempLocked,
      cancelledBookings: byStatus.cancelled,
      totalSlotsBooked,
      totalCapacitySlots,
      occupancyRate,
    };

    if (isOwner) {
      summary.totalRevenue = totalRevenue;
    }

    return {
      range: { from, to, days, fieldId },
      role: String(role || '').toUpperCase(),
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
