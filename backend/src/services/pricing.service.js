import { query as defaultQuery } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';

export const OPEN_HOUR = 6;
export const CLOSE_HOUR = 22;
export const HOUR_STEP = 0.5;
export const MIN_DURATION_MINUTES = 60;
export const MAX_DURATION_MINUTES = (CLOSE_HOUR - OPEN_HOUR) * 60;
export const DEPOSIT_RATE = 0.3;

export const MIN_RATE_VND = 1000;
export const MAX_RATE_VND = 100000000;
export const RATE_STEP_VND = 1000;

export const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Định nghĩa 6 khung giá chuẩn khớp với `dbo.field_rates` (`rate_index` 0..5) trong
 * `database/03_vnua_sports_booking.sql` (`vnua_sports`) và `frontend/js/data.js` (`rates[0..5]`).
 */
export const RATE_BANDS = Object.freeze([
  Object.freeze({ rateIndex: 0, dayGroup: 'WEEKDAY', timeRange: '06:00 – 16:00', tier: 'NORMAL', isGoldenHour: false }),
  Object.freeze({ rateIndex: 1, dayGroup: 'WEEKDAY', timeRange: '16:00 – 18:00', tier: 'GOLDEN', isGoldenHour: true }),
  Object.freeze({ rateIndex: 2, dayGroup: 'WEEKDAY', timeRange: '18:00 – 22:00', tier: 'GOLDEN', isGoldenHour: true }),
  Object.freeze({ rateIndex: 3, dayGroup: 'WEEKEND', timeRange: '06:00 – 16:00', tier: 'NORMAL', isGoldenHour: false }),
  Object.freeze({ rateIndex: 4, dayGroup: 'WEEKEND', timeRange: '16:00 – 18:00', tier: 'GOLDEN', isGoldenHour: true }),
  Object.freeze({ rateIndex: 5, dayGroup: 'WEEKEND', timeRange: '18:00 – 22:00', tier: 'GOLDEN', isGoldenHour: true }),
]);

// Dùng chung cho danh mục sân, báo giá và tạo đơn khi sân chưa lưu đủ sáu đơn giá.
const RATES_BY_TYPE = {
  '5v5': [150000, 180000, 220000, 180000, 220000, 260000],
  '7v7': [200000, 250000, 300000, 250000, 300000, 400000],
  '11v11': [350000, 400000, 500000, 400000, 500000, 600000],
};

export function defaultRatesForType(type) {
  const rates = RATES_BY_TYPE[String(type).toLowerCase()];
  if (!Array.isArray(rates)) throw new AppError(400, 'Loại sân không có giá mặc định');
  return [...rates];
}

// Dữ liệu cho bộ kiểm thử không kết nối SQL. API thật đọc loại sân từ fields.
const TEST_RATES = { 1: RATES_BY_TYPE['7v7'], 2: RATES_BY_TYPE['5v5'], 3: RATES_BY_TYPE['11v11'] };

/**
 * Danh mục dịch vụ mặc định dùng cho unit test không kết nối SQL Server
 * và seed ban đầu vào `dbo.services` của `vnua_sports`.
 */
export const DEFAULT_SERVICES = Object.freeze([
  Object.freeze({ id: 1, name: 'Nước uống', price: 10000 }),
  Object.freeze({ id: 2, name: 'Áo tập', price: 5000 }),
  Object.freeze({ id: 3, name: 'Thuê bóng', price: 20000 }),
]);

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function formatHour(hour) {
  const totalMinutes = Math.round(hour * 60);
  return `${pad2(Math.floor(totalMinutes / 60))}:${pad2(totalMinutes % 60)}`;
}

/**
 * Parse chuỗi YYYY-MM-DD độc lập múi giờ server (dùng Date.UTC) để tránh lệch ngày giữa UTC và GMT+7.
 */
export function parsePlayDate(dateStr) {
  const value = String(dateStr || '').trim();
  if (!DATE_REGEX.test(value)) {
    throw new AppError(400, 'Ngày chơi phải có định dạng YYYY-MM-DD');
  }

  const [year, month, day] = value.split('-').map(Number);
  const utcDate = new Date(Date.UTC(year, month - 1, day));

  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    throw new AppError(400, 'Ngày chơi không hợp lệ');
  }

  const dayOfWeek = utcDate.getUTCDay(); // 0 = CN, 6 = T7
  return {
    date: value,
    dayOfWeek,
    isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
  };
}

/**
 * Kiểm tra cấu hình đủ 6 mức giá hợp lệ (1.000đ <= giá <= 100.000.000đ, bội số 1.000đ).
 */
export function validateFieldRates(rates) {
  if (!Array.isArray(rates) || rates.length !== 6) {
    throw new AppError(422, 'Cấu hình bảng giá sân phải có đủ 6 mức giá (rateIndex 0..5)');
  }

  const normalized = rates.map((value, index) => {
    const price = Number(value);
    if (
      !Number.isInteger(price) ||
      price < MIN_RATE_VND ||
      price > MAX_RATE_VND ||
      price % RATE_STEP_VND !== 0
    ) {
      throw new AppError(
        422,
        `Mức giá tại rateIndex ${index} không hợp lệ (1.000đ – 100.000.000đ, bội số 1.000đ)`
      );
    }
    return price;
  });

  return normalized;
}

/**
 * Trả về RateIndex (0..5) theo ngày Việt Nam và giờ bắt đầu (6 <= hour < 22).
 */
export function getRateIndex(dateStr, hour) {
  const { isWeekend } = parsePlayDate(dateStr);
  const numericHour = Number(hour);
  if (Number.isNaN(numericHour) || numericHour < OPEN_HOUR || numericHour >= CLOSE_HOUR) {
    throw new AppError(400, 'Giờ bắt đầu phải nằm trong khoảng 06:00 – 21:30');
  }

  const offset = isWeekend ? 3 : 0;
  if (numericHour < 16) return offset;
  return numericHour < 18 ? offset + 1 : offset + 2;
}

/**
 * Trả về đầy đủ metadata của mức giá áp dụng tại (date, hour).
 */
export function getRateMeta(dateStr, hour, rates) {
  const validatedRates = validateFieldRates(rates);
  const rateIndex = getRateIndex(dateStr, hour);
  const band = RATE_BANDS[rateIndex];

  return {
    ...band,
    ratePerHour: validatedRates[rateIndex],
  };
}

/**
 * Chuẩn hóa khung giờ đặt từ { hour, minutes } hoặc { timeSlotIds }.
 */
export function normalizeSlotWindow({ hour, minutes, timeSlotIds }, { allowShortSlot = false } = {}) {
  let startHour;
  let durationMinutes;
  let slotIndices;

  if (Array.isArray(timeSlotIds) && timeSlotIds.length > 0) {
    slotIndices = [...new Set(timeSlotIds.map(Number))].sort((a, b) => a - b);
    if (slotIndices.some((s) => !Number.isInteger(s) || s < 0 || s >= (CLOSE_HOUR - OPEN_HOUR) / HOUR_STEP)) {
      throw new AppError(400, 'timeSlotIds không hợp lệ');
    }

    for (let i = 1; i < slotIndices.length; i += 1) {
      if (slotIndices[i] !== slotIndices[i - 1] + 1) {
        throw new AppError(400, 'Các khung giờ đặt sân phải liên tiếp nhau');
      }
    }

    startHour = OPEN_HOUR + slotIndices[0] * HOUR_STEP;
    durationMinutes = slotIndices.length * 30;
  } else if (hour !== undefined && minutes !== undefined) {
    startHour = Number(hour);
    durationMinutes = Number(minutes);
    if (
      Number.isNaN(startHour) ||
      !Number.isInteger(Math.round(startHour * 2)) ||
      Math.abs(startHour * 2 - Math.round(startHour * 2)) > 1e-9
    ) {
      throw new AppError(400, 'Giờ bắt đầu phải là bội số của 30 phút (bước 0.5)');
    }
    const startSlot = Math.round((startHour - OPEN_HOUR) * 2);
    const slotCount = durationMinutes / 30;
    slotIndices = Number.isInteger(slotCount) && slotCount > 0 && durationMinutes <= MAX_DURATION_MINUTES
      ? Array.from({ length: slotCount }, (_, i) => startSlot + i)
      : [];
  } else {
    throw new AppError(400, 'Thiếu thông tin khung giờ đặt sân (cần hour/minutes hoặc timeSlotIds)');
  }

  const minDuration = allowShortSlot ? 30 : MIN_DURATION_MINUTES;
  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < minDuration ||
    durationMinutes > MAX_DURATION_MINUTES ||
    durationMinutes % 30 !== 0
  ) {
    throw new AppError(
      400,
      `Thời lượng đặt sân phải tối thiểu ${minDuration} phút và là bội số của 30 phút`
    );
  }

  const endHour = startHour + durationMinutes / 60;
  if (startHour < OPEN_HOUR || endHour > CLOSE_HOUR) {
    throw new AppError(400, 'Khung giờ đặt sân phải nằm trong khoảng 06:00 – 22:00');
  }

  return { startHour, minutes: durationMinutes, endHour, slotIndices };
}

/**
 * Chuẩn hóa danh sách dịch vụ đi kèm. Tuyệt đối KHÔNG tin giá/tên do client gửi lên.
 * Gộp các phần tử trùng serviceId TRƯỚC khi kiểm tra tổng số lượng nằm trong 1..99
 * (đảm bảo khớp ràng buộc CK_booking_extras_quantity).
 */
export function resolveExtras(extrasInput, servicesCatalog, { allowZero = false } = {}) {
  if (!Array.isArray(extrasInput) || extrasInput.length === 0) {
    return [];
  }

  const catalogById = new Map(servicesCatalog.map((s) => [Number(s.id), s]));
  const aggregated = new Map();

  for (const item of extrasInput) {
    const serviceId = Number(item?.serviceId ?? item?.id);
    const count = Number(item?.count ?? item?.quantity ?? 0);

    if (!Number.isInteger(serviceId) || serviceId <= 0) {
      throw new AppError(400, 'serviceId trong extras không hợp lệ');
    }
    if (!Number.isInteger(count) || count < (allowZero ? 0 : 1) || count > 99) {
      throw new AppError(
        400,
        allowZero
          ? 'Số lượng dịch vụ phải là số nguyên từ 0 đến 99'
          : 'Số lượng dịch vụ phải là số nguyên từ 1 đến 99'
      );
    }

    if (count === 0 && allowZero) {
      continue;
    }

    const service = catalogById.get(serviceId);
    if (!service) {
      throw new AppError(404, `Không tìm thấy dịch vụ với id=${serviceId}`);
    }
    const isActive = service.isActive ?? service.is_active ?? true;
    if (!isActive) {
      throw new AppError(409, `Dịch vụ đã ngừng cung cấp: ${service.name}`);
    }

    const nextCount = (aggregated.get(serviceId)?.count || 0) + count;
    if (nextCount > 99) {
      throw new AppError(400, 'Tổng số lượng cho mỗi dịch vụ phải là số nguyên từ 1 đến 99');
    }

    aggregated.set(serviceId, {
      service,
      count: nextCount,
    });
  }

  return Array.from(aggregated.values()).map(({ service, count }) => {
    const unitPrice = Number(service.price ?? service.unit_price ?? 0);
    return {
      label: `${service.name} × ${count}`,
      cost: Math.round(unitPrice * count),
      type: 'SERVICE',
      serviceId: Number(service.id),
      unitPrice,
      count,
    };
  });
}

/**
 * Tách các đoạn giá sân (khớp cấu trúc dbo.booking_lines) để tái sử dụng cho calculateBill và tạo đơn.
 */
export function buildFieldLineSegments({
  rates,
  date,
  hour,
  minutes,
  timeSlotIds,
  allowShortSlot = false,
}) {
  const validatedRates = validateFieldRates(rates);
  const { date: normalizedDate } = parsePlayDate(date);
  const windowInfo = normalizeSlotWindow({ hour, minutes, timeSlotIds }, { allowShortSlot });

  const segments = [];
  const appliedRateMap = new Map();
  let cursor = windowInfo.startHour;

  while (cursor < windowInfo.endHour) {
    const from = cursor;
    const rateIndex = getRateIndex(normalizedDate, cursor);
    const ratePerHour = validatedRates[rateIndex];
    const band = RATE_BANDS[rateIndex];

    cursor += HOUR_STEP;
    while (cursor < windowInfo.endHour && getRateIndex(normalizedDate, cursor) === rateIndex) {
      cursor += HOUR_STEP;
    }

    const startSlot = Math.round((from - OPEN_HOUR) / HOUR_STEP);
    const slotCount = Math.round((cursor - from) / HOUR_STEP);
    const cost = Math.round((cursor - from) * ratePerHour);

    segments.push({
      startSlot,
      slotCount,
      rateIndex,
      unitPrice: ratePerHour,
      amount: cost,
      line: {
        label: `${formatHour(from)} – ${formatHour(cursor)}`,
        cost,
        type: 'FIELD',
        rateIndex,
        ratePerHour,
        tier: band.tier,
        isGoldenHour: band.isGoldenHour,
        dayGroup: band.dayGroup,
      },
    });

    if (!appliedRateMap.has(rateIndex)) {
      appliedRateMap.set(rateIndex, {
        ...band,
        ratePerHour,
      });
    }
  }

  return {
    windowInfo,
    segments,
    appliedRates: Array.from(appliedRateMap.values()),
  };
}

// Báo giá và tạo đơn dùng chung phép tính. Khi tạo đơn còn cần các dòng để lưu vào SQL.
export function buildBookingBill({
  rates,
  date,
  hour,
  minutes,
  timeSlotIds,
  extras = [],
  servicesCatalog = DEFAULT_SERVICES,
  allowShortSlot = false,
}) {
  const { segments, appliedRates } = buildFieldLineSegments({
    rates,
    date,
    hour,
    minutes,
    timeSlotIds,
    allowShortSlot,
  });

  const lines = segments.map((seg) => seg.line);
  const serviceLines = resolveExtras(extras, servicesCatalog);
  lines.push(...serviceLines);

  const total = lines.reduce((sum, line) => sum + line.cost, 0);
  const deposit = Math.round(total * DEPOSIT_RATE);
  const bill = { lines, added: [], total, deposit, remaining: total - deposit, appliedRates };
  return { bill, segments, serviceLines };
}

export function calculateBill(input) {
  return buildBookingBill(input).bill;
}

/**
 * Tạo service tính giá có thể inject nguồn dữ liệu bảng giá/dịch vụ từ DB hoặc in-memory.
 */
export function createPricingService({
  fieldRatesMap = TEST_RATES,
  servicesCatalog = DEFAULT_SERVICES,
  getFieldRates: customGetFieldRates,
  getServices: customGetServices,
} = {}) {
  const ratesStore = new Map(
    Object.entries(fieldRatesMap).map(([id, rates]) => [Number(id), [...rates]])
  );
  const servicesStore = servicesCatalog.map((s) => ({ ...s }));

  async function resolveFieldRates(fieldId, executor = null) {
    const numericId = Number(fieldId);
    if (!Number.isInteger(numericId) || numericId <= 0) {
      throw new AppError(400, 'fieldId không hợp lệ');
    }

    if (customGetFieldRates) {
      const rates = await customGetFieldRates(numericId, executor);
      if (!rates) {
        throw new AppError(404, 'Không tìm thấy cấu hình bảng giá cho sân');
      }
      return validateFieldRates(rates);
    }

    const found = ratesStore.get(numericId);
    if (!found) {
      throw new AppError(404, 'Không tìm thấy cấu hình bảng giá cho sân');
    }
    return validateFieldRates(found);
  }

  async function resolveServices(executor = null) {
    if (customGetServices) {
      return (await customGetServices(executor)) || [];
    }
    return servicesStore;
  }

  return {
    getFieldRates: resolveFieldRates,
    getServices: resolveServices,

    getFieldRatesSync(fieldId) {
      const found = ratesStore.get(Number(fieldId));
      if (!found) {
        throw new AppError(404, 'Không tìm thấy cấu hình bảng giá cho sân');
      }
      return validateFieldRates(found);
    },

    setFieldRates(fieldId, rates) {
      const numericId = Number(fieldId);
      if (!Number.isInteger(numericId) || numericId <= 0) {
        throw new AppError(400, 'fieldId không hợp lệ');
      }
      const validated = validateFieldRates(rates);
      ratesStore.set(numericId, validated);
      return [...validated];
    },

    getSlotPrice(fieldId, date, hour) {
      const rates = this.getFieldRatesSync(fieldId);
      return getRateMeta(date, hour, rates);
    },

    async quote({
      fieldId,
      date,
      bookingDate,
      hour,
      minutes,
      timeSlotIds,
      extras = [],
      allowShortSlot = false,
      executor = null,
    } = {}) {
      const targetDate = date || bookingDate;
      const rates = await resolveFieldRates(fieldId, executor);
      const hasExtras = Array.isArray(extras) ? extras.length > 0 : Boolean(extras);
      const catalog = hasExtras ? await resolveServices(executor) : [];
      const windowInfo = normalizeSlotWindow({ hour, minutes, timeSlotIds }, { allowShortSlot });
      const bill = calculateBill({
        rates,
        date: targetDate,
        hour: windowInfo.startHour,
        minutes: windowInfo.minutes,
        extras,
        servicesCatalog: catalog,
        allowShortSlot,
      });

      return {
        fieldId: Number(fieldId),
        date: parsePlayDate(targetDate).date,
        hour: windowInfo.startHour,
        minutes: windowInfo.minutes,
        bill,
      };
    },
  };
}

async function readFieldRatesFromDb(fieldId, executor = null) {
  const exec = (text, params) =>
    typeof executor?.query === 'function' ? executor.query(text, params) : defaultQuery(text, params, executor);

  const ratesRes = await exec(
    'SELECT rate_index, price_per_hour FROM dbo.field_rates WHERE field_id = @p1 ORDER BY rate_index ASC',
    [fieldId]
  );

  const arr = Array(6).fill(null);
  for (const row of ratesRes.rows || []) {
    const idx = Number(row.rate_index);
    if (idx >= 0 && idx < 6) {
      arr[idx] = Number(row.price_per_hour);
    }
  }

  if (arr.every((v) => Number.isInteger(v) && v > 0)) {
    return arr;
  }

  // Quy ước tương thích `vnua_sports`: nếu sân chưa lưu đủ 6 dòng trong `dbo.field_rates`,
  // dùng bảng giá mặc định theo loại sân (`5v5`, `7v7`, `11v11`) giống `field.service.js`.
  const fieldRes = await exec('SELECT id, type FROM dbo.fields WHERE id = @p1', [fieldId]);
  if (!fieldRes.rows || fieldRes.rows.length === 0) {
    return null;
  }

  return defaultRatesForType(fieldRes.rows[0].type);
}

/**
 * Đọc toàn bộ dịch vụ từ dbo.services (kể cả is_active = 0) để resolveExtras phân biệt
 * chính xác dịch vụ không tồn tại (404) vs ngừng cung cấp (409).
 */
async function readServicesFromDb(executor = null) {
  const exec = (text, params) =>
    typeof executor?.query === 'function' ? executor.query(text, params) : defaultQuery(text, params, executor);

  const res = await exec(
    'SELECT id, name, unit_price, is_active FROM dbo.services ORDER BY id ASC',
    []
  );

  return (res.rows || []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    price: Number(row.unit_price),
    isActive: Boolean(row.is_active),
  }));
}

export const pricingService = createPricingService({
  getFieldRates: readFieldRatesFromDb,
  getServices: readServicesFromDb,
});
