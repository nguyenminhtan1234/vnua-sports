import crypto from 'node:crypto';
import { getVietnamDateString, getBookingTimeBoundsUtc, isPendingExpired } from '../utils/bookingTime.js';
import { getPool, query as execQuery, sql } from '../config/db.js';
import { AppError } from '../utils/apiResponse.js';
import {
  buildBookingBill,
  formatHour,
  normalizeSlotWindow,
  OPEN_HOUR,
  parsePlayDate,
  pricingService as defaultPricingService,
  RATE_BANDS,
  resolveExtras,
} from './pricing.service.js';

const HOLD_MINUTES = 10;
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHONE_REGEX = /^[0-9+\-\s()]{8,25}$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const VALID_BOOKING_STATUSES = new Set([
  'TEMP_LOCKED',
  'PENDING_CONFIRMATION',
  'CONFIRMED',
  'IN_USE',
  'PENDING_PAYMENT',
  'COMPLETED',
  'CANCELLED',
  'EXPIRED',
]);
const PAYMENT_METHODS = new Set(['QR_TRANSFER', 'AT_FIELD']);
const BOOKING_SELECT_COLUMNS = `
  b.id, b.code, b.user_id, b.field_id, f.name AS field_name,
  b.booking_date, b.start_hour, b.minutes, b.status, b.payment_method,
  b.hold_expires_at, b.cancel_reason, b.contact_name, b.contact_phone,
  b.contact_email, b.original_total, b.deposit, b.total, b.paid,
  b.checked_in_at, b.checked_out_at, b.created_at, b.updated_at
`;

function generateBookingCode() {
  return `VNUA-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

function normalizeCode(code) {
  const value = String(code || '').trim().toUpperCase();
  if (!value) {
    throw new AppError(400, 'Mã đơn đặt sân không hợp lệ');
  }
  return value;
}

function isUniqueConstraintError(err) {
  return err?.number === 2627 || err?.number === 2601 || err?.code === '23505';
}

function parsePaymentMethod(value, defaultMethod = 'AT_FIELD') {
  if (value === undefined || value === null || String(value).trim() === '') {
    return defaultMethod;
  }
  const normalized = String(value).trim().toUpperCase();
  if (!PAYMENT_METHODS.has(normalized)) {
    throw new AppError(400, 'paymentMethod không hợp lệ');
  }
  return normalized;
}

function parseRequestId(rawRequestId) {
  if (rawRequestId === undefined || rawRequestId === null || String(rawRequestId).trim() === '') {
    return { requestId: crypto.randomUUID(), explicit: false };
  }
  const trimmed = String(rawRequestId).trim();
  if (!UUID_REGEX.test(trimmed)) {
    throw new AppError(400, 'requestId / Idempotency-Key phải có định dạng UUID hợp lệ');
  }
  return { requestId: trimmed.toLowerCase(), explicit: true };
}

function parseCancelReason(body = {}) {
  const raw = body?.reason ?? body?.cancelReason;
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return null;
  }
  const trimmed = String(raw).trim();
  if (trimmed.length > 500) {
    throw new AppError(400, 'Lý do hủy không được vượt quá 500 ký tự');
  }
  return trimmed;
}

function validateContact(body = {}) {
  const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
  if (!contactName || contactName.length > 100) {
    throw new AppError(400, 'contactName là bắt buộc (1–100 ký tự)');
  }

  const contactPhone = typeof body.contactPhone === 'string' ? body.contactPhone.trim() : '';
  if (!contactPhone || contactPhone.length > 25 || !PHONE_REGEX.test(contactPhone)) {
    throw new AppError(400, 'contactPhone là bắt buộc và phải hợp lệ');
  }

  let contactEmail = null;
  if (body.contactEmail !== undefined && body.contactEmail !== null && String(body.contactEmail).trim() !== '') {
    const trimmedEmail = String(body.contactEmail).trim();
    if (trimmedEmail.length > 255 || !EMAIL_REGEX.test(trimmedEmail)) {
      throw new AppError(400, 'contactEmail không hợp lệ');
    }
    contactEmail = trimmedEmail;
  }

  return { contactName, contactPhone, contactEmail };
}

function normalizeBookingInput(body = {}) {
  const fieldId = Number(body.fieldId);
  const bookingDate = parsePlayDate(body.bookingDate || body.date).date;
  const paymentMethod = parsePaymentMethod(body.paymentMethod, 'QR_TRANSFER');

  if (!Number.isInteger(fieldId) || fieldId <= 0) {
    throw new AppError(400, 'fieldId không hợp lệ');
  }

  const contact = validateContact(body);

  const windowInfo = normalizeSlotWindow(body);

  // Client cũ có thể bỏ qua expectedBill. Nếu gửi, phải đối chiếu đủ cả hai số tiền.
  const { expectedBill } = body;
  if (expectedBill !== undefined && (
    !Number.isSafeInteger(expectedBill?.total) || expectedBill.total < 0 ||
    !Number.isSafeInteger(expectedBill?.deposit) || expectedBill.deposit < 0
  )) {
    throw new AppError(400, 'Tổng tiền và tiền cọc đã xác nhận phải là số nguyên không âm');
  }

  return {
    fieldId,
    expectedBill,
    bookingDate,
    paymentMethod,
    slotIndices: windowInfo.slotIndices,
    startHour: windowInfo.startHour,
    minutes: windowInfo.minutes,
    extras: Array.isArray(body.extras) ? body.extras : [],
    ...contact,
  };
}

function serviceNameFromLine(line) {
  const idx = String(line.label || '').lastIndexOf(' × ');
  return idx >= 0 ? line.label.slice(0, idx) : String(line.label || '');
}

function computePaymentStatus(total, deposit, paid) {
  if (total > 0 && paid >= total) return 'PAID';
  if (deposit > 0 && paid >= deposit && paid < total) return 'DEPOSIT_PAID';
  return 'UNPAID';
}

function toIsoOrNull(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function buildSlotIndicesFromRow(row, lines) {
  if (lines.length > 0) {
    const indices = [];
    for (const line of lines) {
      const startSlot = Number(line.start_slot);
      const count = Number(line.slot_count);
      for (let i = 0; i < count; i += 1) {
        indices.push(startSlot + i);
      }
    }
    return indices;
  }
  const startSlot = Math.round((Number(row.start_hour) - OPEN_HOUR) * 2);
  const slotCount = Math.max(1, Math.round(Number(row.minutes) / 30));
  return Array.from({ length: slotCount }, (_, i) => startSlot + i);
}

function formatBookingResponse(row, fieldLines, extraRows, fallbackBill = null) {
  const isLegacy =
    row.original_total === null ||
    row.original_total === undefined ||
    row.total === null ||
    row.total === undefined;

  let lines = [];
  let added = [];
  let appliedRates = [];
  let total;
  let deposit;
  let paid;

  if (isLegacy) {
    lines = fallbackBill?.lines || [];
    added = fallbackBill?.added || [];
    appliedRates = fallbackBill?.appliedRates || [];
    total = Number(fallbackBill?.total ?? 0);
    deposit = Number(fallbackBill?.deposit ?? 0);
    paid = 0;
  } else {
    const sortedLines = [...fieldLines].sort((a, b) => Number(a.start_slot) - Number(b.start_slot));
    const appliedRateMap = new Map();

    for (const line of sortedLines) {
      const startSlot = Number(line.start_slot);
      const slotCount = Number(line.slot_count);
      const rateIndex = Number(line.rate_index);
      const unitPrice = Number(line.unit_price);
      const amount = Number(line.amount);
      const fromHour = OPEN_HOUR + startSlot * 0.5;
      const toHour = fromHour + slotCount * 0.5;
      const band = RATE_BANDS[rateIndex];

      lines.push({
        label: `${formatHour(fromHour)} – ${formatHour(toHour)}`,
        cost: amount,
        type: 'FIELD',
        rateIndex,
        ratePerHour: unitPrice,
        tier: band.tier,
        isGoldenHour: band.isGoldenHour,
        dayGroup: band.dayGroup,
      });

      if (!appliedRateMap.has(rateIndex)) {
        appliedRateMap.set(rateIndex, {
          ...band,
          ratePerHour: unitPrice,
        });
      }
    }

    appliedRates = Array.from(appliedRateMap.values());

    for (const ex of extraRows) {
      const serviceId = Number(ex.service_id);
      const unitPrice = Number(ex.unit_price);
      const count = Number(ex.quantity);
      const phase = String(ex.phase || '').toUpperCase();

      if (phase === 'PREORDER') {
        lines.push({
          label: `${ex.name_snapshot} × ${count}`,
          cost: Math.round(unitPrice * count),
          type: 'SERVICE',
          serviceId,
          unitPrice,
          count,
        });
      } else if (phase === 'ON_SITE') {
        added.push({
          serviceId,
          name: ex.name_snapshot,
          price: unitPrice,
          count,
        });
      }
    }

    total = Number(row.total);
    deposit = Number(row.deposit ?? 0);
    paid = Number(row.paid ?? 0);
  }

  const closed = row.status === 'CANCELLED' || row.status === 'EXPIRED';
  const remaining = closed ? 0 : Math.max(0, total - paid);
  const paymentStatus = computePaymentStatus(total, deposit, paid);

  return {
    id: Number(row.id),
    code: row.code,
    userId: Number(row.user_id),
    fieldId: Number(row.field_id),
    fieldName: row.field_name ?? null,
    date: row.booking_date,
    bookingDate: row.booking_date,
    hour: Number(row.start_hour),
    startHour: Number(row.start_hour),
    minutes: Number(row.minutes),
    contactName: row.contact_name ?? null,
    contactPhone: row.contact_phone ?? null,
    contactEmail: row.contact_email ?? null,
    status: row.status,
    paymentMethod: row.payment_method,
    paymentStatus,
    holdExpiresAt: toIsoOrNull(row.hold_expires_at),
    cancelReason: row.cancel_reason ?? null,
    checkedInAt: toIsoOrNull(row.checked_in_at),
    checkedOutAt: toIsoOrNull(row.checked_out_at),
    createdAt: toIsoOrNull(row.created_at),
    updatedAt: toIsoOrNull(row.updated_at),
    slotIndices: buildSlotIndicesFromRow(row, fieldLines),
    paid,
    total,
    deposit,
    remaining,
    bill: {
      lines,
      added,
      total,
      deposit,
      remaining,
      appliedRates,
    },
  };
}

function assertRoleOwner(requester) {
  if (requester?.role !== 'OWNER') {
    throw new AppError(403, 'Chỉ quản lý (OWNER) được thực hiện thao tác này');
  }
}

function assertOwnerOrBookingCustomer(bookingRow, requester) {
  const isOwner = requester?.role === 'OWNER';
  const isCustomerBooking =
    requester?.role === 'CUSTOMER' && Number(bookingRow.user_id) === Number(requester.id);
  if (!isOwner && !isCustomerBooking) {
    throw new AppError(403, 'Bạn không có quyền thao tác trên đơn đặt sân này');
  }
}

function isExpired(row, nowDate) {
  return isPendingExpired(row, nowDate.getTime()) || isTempHoldExpired(row, nowDate);
}

function isTempHoldExpired(row, nowDate) {
  return (
    row.status === 'TEMP_LOCKED' &&
    Boolean(row.hold_expires_at) &&
    new Date(row.hold_expires_at).getTime() <= nowDate.getTime()
  );
}

/**
 * Adapter transaction mặc định cho SQL Server (`mssql`).
 */
async function createSqlServerTx() {
  const pool = await getPool();
  const tx = new sql.Transaction(pool);
  return {
    async begin() {
      await tx.begin(sql.ISOLATION_LEVEL.READ_COMMITTED);
    },
    async query(text, params = []) {
      return execQuery(text, params, tx);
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

export function createBookingService(
  txFactory = createSqlServerTx,
  {
    pricingService = defaultPricingService,
    db = null,
    now = () => new Date(),
  } = {}
) {
  const readDb = db || (txFactory === createSqlServerTx ? { query: execQuery } : null);

  async function runTx(fn) {
    const tx = await txFactory();
    let committed = false;
    try {
      await tx.begin();
      const result = await fn(tx, () => {
        committed = true;
      });
      if (!committed) {
        await tx.commit();
        committed = true;
      }
      return result;
    } catch (err) {
      if (!committed) {
        await tx.rollback().catch(() => {});
      }
      throw err;
    } finally {
      tx.release?.();
    }
  }

  async function runRead(sqlText, params = []) {
    if (readDb) {
      return readDb.query(sqlText, params);
    }
    return runTx((tx) => tx.query(sqlText, params));
  }

  async function computeLegacyBill(row, executor) {
    try {
      const minutes = Number(row.minutes);
      const quote = await pricingService.quote({
        fieldId: Number(row.field_id),
        date: row.booking_date,
        hour: Number(row.start_hour),
        minutes,
        extras: [],
        allowShortSlot: minutes < 60,
        executor,
      });
      return quote.bill;
    } catch (err) {
      if (err instanceof AppError) {
        throw err;
      }
      throw new AppError(500, 'Không thể dựng lại hóa đơn cho đơn đặt sân thiếu snapshot');
    }
  }

  async function loadBookingDetails(executor, ids) {
    const details = new Map(ids.map(id => [id, { lines: [], extras: [], payments: [] }]));
    // Chia lô để tránh giới hạn số tham số SQL Server khi quản lý xem nhiều phiếu.
    for (let i = 0; i < ids.length; i += 1000) {
      const batch = ids.slice(i, i + 1000);
      const params = batch.map((_, index) => '@p' + (index + 1)).join(', ');
      const lines = await executor.query(
        `SELECT id, booking_id, start_slot, slot_count, rate_index, unit_price, amount
         FROM dbo.booking_lines
         WHERE booking_id IN (${params}) ORDER BY booking_id, start_slot`,
        batch
      );
      const extras = await executor.query(
        `SELECT id, booking_id, service_id, name_snapshot, unit_price, quantity, phase
         FROM dbo.booking_extras
         WHERE booking_id IN (${params}) ORDER BY booking_id, id`,
        batch
      );
      const payments = await executor.query(
        `SELECT booking_id, kind, amount, method, occurred_at FROM dbo.payments
         WHERE status = 'SUCCESS' AND booking_id IN (${params}) ORDER BY booking_id, occurred_at, id`,
        batch
      );

      for (const line of lines.rows) details.get(line.booking_id).lines.push(line);
      for (const extra of extras.rows) details.get(extra.booking_id).extras.push(extra);
      for (const p of payments.rows) {
        details.get(p.booking_id).payments.push({
          kind: p.kind,
          amount: Number(p.amount),
          method: p.method,
          occurredAt: toIsoOrNull(p.occurred_at),
        });
      }
    }
    return details;
  }

  async function hydrateBookingRow(executor, row, details = null) {
    const { lines, extras, payments } = details ?? (await loadBookingDetails(executor, [row.id])).get(row.id);
    const isLegacy =
      row.original_total === null ||
      row.original_total === undefined ||
      row.total === null ||
      row.total === undefined;

    if (isLegacy) {
      const fallbackBill = await computeLegacyBill(row, executor);
      return { ...formatBookingResponse(row, [], [], fallbackBill), payments };
    }

    return { ...formatBookingResponse(row, lines, extras), payments };
  }

  async function hydrateBookingList(rows) {
    const executor = { query: runRead };
    const details = await loadBookingDetails(executor, rows.map(row => row.id));
    const results = [];
    for (const row of rows) {
      results.push(await hydrateBookingRow(executor, row, details.get(row.id)));
    }
    return results;
  }

  async function refreshExpiredBooking(row) {
    const { id: bookingId, field_id: fieldId } = row;
    return runTx(async (tx) => {
      await tx.query('SELECT id, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1', [
        fieldId,
      ]);
      const lockedRes = await tx.query(
        `SELECT ${BOOKING_SELECT_COLUMNS}
         FROM bookings b WITH (UPDLOCK, ROWLOCK)
         JOIN fields f ON f.id = b.field_id
         WHERE b.id = @p1`,
        [bookingId]
      );
      const locked = lockedRes.rows[0];
      if (!locked) throw new AppError(404, 'Không tìm thấy đơn đặt sân');
      // Worker hoặc giao dịch nhận cọc có thể đã thay đổi đơn trong lúc chờ khóa.
      if (!isExpired(locked, now())) return locked;

      const updated = await tx.query(
        `UPDATE bookings
         SET status = 'EXPIRED', updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.updated_at
         WHERE id = @p1 AND status = @p2`,
        [bookingId, locked.status]
      );
      await tx.query('DELETE FROM booking_slots WHERE booking_id = @p1', [bookingId]);
      return { ...locked, status: 'EXPIRED', updated_at: updated.rows[0].updated_at };
    });
  }

  async function refreshExpiredBookings(rows) {
    const currentNow = now();
    for (const [i, row] of rows.entries()) {
      if (isExpired(row, currentNow)) rows[i] = await refreshExpiredBooking(row);
    }
    return rows;
  }

  async function lockBookingByCode(tx, normalizedCode) {
    // Đọc field_id không khóa trước (field_id bất biến) để đảm bảo thứ tự khóa fields -> bookings.
    const lookupRes = await runRead('SELECT id, field_id, user_id FROM bookings WHERE code = @p1', [
      normalizedCode,
    ]);
    if (lookupRes.rows.length === 0) {
      throw new AppError(404, 'Không tìm thấy đơn đặt sân');
    }

    const fieldId = Number(lookupRes.rows[0].field_id);
    const fieldRes = await tx.query(
      'SELECT id, name, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1',
      [fieldId]
    );
    const fieldName = fieldRes.rows[0]?.name ?? null;

    const bookingRes = await tx.query(
      `SELECT id, code, user_id, field_id, booking_date, start_hour, minutes, status, payment_method,
              hold_expires_at, cancel_reason, contact_name, contact_phone, contact_email,
              original_total, deposit, total, paid, checked_in_at, checked_out_at, created_at, updated_at
       FROM bookings WITH (UPDLOCK, ROWLOCK)
       WHERE id = @p1`,
      [lookupRes.rows[0].id]
    );

    if (bookingRes.rows.length === 0) {
      throw new AppError(404, 'Không tìm thấy đơn đặt sân');
    }

    return {
      ...bookingRes.rows[0],
      field_name: fieldName,
      field_status: fieldRes.rows[0]?.status,
    };
  }

  async function checkPaymentIdempotency(tx, booking, requestId, expectedKind) {
    const existingRes = await tx.query(
      `SELECT id, booking_id, kind, amount, method, status, request_id
       FROM dbo.payments WITH (UPDLOCK, ROWLOCK)
       WHERE request_id = @p1`,
      [requestId]
    );
    if (existingRes.rows.length === 0) {
      return { matched: false };
    }
    const payment = existingRes.rows[0];
    if (
      Number(payment.booking_id) !== Number(booking.id) ||
      String(payment.kind || '').toUpperCase() !== expectedKind
    ) {
      throw new AppError(409, 'requestId / Idempotency-Key đã được sử dụng cho giao dịch khác');
    }
    if (String(payment.status || '').toUpperCase() !== 'SUCCESS') {
      throw new AppError(409, 'requestId / Idempotency-Key đã tồn tại với trạng thái chưa hoàn tất');
    }
    return { matched: true, payment };
  }

  async function insertPayment(tx, { bookingId, kind, amount, method, recordedBy, requestId }) {
    try {
      await tx.query(
        `INSERT INTO dbo.payments (booking_id, kind, amount, method, status, occurred_at, recorded_by, request_id)
         VALUES (@p1, @p2, @p3, @p4, 'SUCCESS', SYSUTCDATETIME(), @p5, @p6)`,
        [bookingId, kind, amount, method, recordedBy ?? null, requestId]
      );
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(409, 'Giao dịch trùng requestId / Idempotency-Key');
      }
      throw err;
    }
  }

  async function quoteBooking(rawBody = {}) {
    return pricingService.quote({
      fieldId: rawBody.fieldId,
      date: rawBody.date || rawBody.bookingDate,
      hour: rawBody.hour,
      minutes: rawBody.minutes,
      timeSlotIds: rawBody.timeSlotIds,
      extras: rawBody.extras,
      executor: readDb ? { query: runRead } : null,
    });
  }

  async function getBookingByCode(code, requester) {
    const normalizedCode = normalizeCode(code);
    const res = await runRead(
      `SELECT ${BOOKING_SELECT_COLUMNS}
       FROM bookings b
       JOIN fields f ON f.id = b.field_id
       WHERE b.code = @p1`,
      [normalizedCode]
    );

    if (res.rows.length === 0) {
      throw new AppError(404, 'Không tìm thấy đơn đặt sân');
    }

    assertOwnerOrBookingCustomer(res.rows[0], requester);
    const [row] = await refreshExpiredBookings(res.rows);
    return hydrateBookingRow({ query: runRead }, row);
  }

  async function listBookings(filters = {}, requester) {
    assertRoleOwner(requester);

    const conditions = [];
    const params = [];

    const status = String(filters.status ?? '').trim().toUpperCase();
    if (status) {
      if (!VALID_BOOKING_STATUSES.has(status)) {
        throw new AppError(400, 'status lọc không hợp lệ');
      }
      if (status === 'EXPIRED') {
        // Xét cả đơn vừa hết hạn mà Worker chưa quét, sau đó lọc lại theo trạng thái mới.
        conditions.push("b.status IN ('EXPIRED', 'TEMP_LOCKED', 'PENDING_CONFIRMATION')");
      } else {
        params.push(status);
        conditions.push(`b.status = @p${params.length}`);
      }
    }

    if (filters.date !== undefined && filters.date !== null && String(filters.date).trim() !== '') {
      const validDate = parsePlayDate(filters.date).date;
      params.push(validDate);
      conditions.push(`b.booking_date = @p${params.length}`);
    }

    if (filters.fieldId !== undefined && filters.fieldId !== null && String(filters.fieldId).trim() !== '') {
      const fieldId = Number(filters.fieldId);
      if (!Number.isInteger(fieldId) || fieldId <= 0) {
        throw new AppError(400, 'fieldId không hợp lệ');
      }
      params.push(fieldId);
      conditions.push(`b.field_id = @p${params.length}`);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const res = await runRead(
      `SELECT ${BOOKING_SELECT_COLUMNS}
       FROM bookings b
       JOIN fields f ON f.id = b.field_id
       ${whereClause}
       ORDER BY b.created_at DESC, b.id DESC`,
      params
    );

    const rows = await refreshExpiredBookings(res.rows || []);
    const filteredRows = status ? rows.filter(row => row.status === status) : rows;

    return hydrateBookingList(filteredRows);
  }

  async function getMyBookings(userId) {
    const res = await runRead(
      `SELECT ${BOOKING_SELECT_COLUMNS}
       FROM bookings b
       JOIN fields f ON f.id = b.field_id
       WHERE b.user_id = @p1
       ORDER BY b.created_at DESC, b.id DESC`,
      [userId]
    );

    const rows = await refreshExpiredBookings(res.rows || []);
    return hydrateBookingList(rows);
  }

  // Cả đặt mới và nhận sớm đều phải giữ khóa dòng sân trước khi kiểm tra các ô giờ.
  async function checkSlots(tx, input, currentNow) {
    // Xây dựng danh sách tham số IN (@p3, @p4, ...) cho T-SQL
    const slotPlaceholders = input.slotIndices.map((_, i) => `@p${i + 3}`).join(', ');
    const existingSlotsRes = await tx.query(
      `SELECT bs.id, bs.slot_index, bs.status, b.id AS booking_id, b.hold_expires_at
       FROM booking_slots bs WITH (UPDLOCK, ROWLOCK)
       JOIN bookings b WITH (UPDLOCK, ROWLOCK) ON b.id = bs.booking_id
       WHERE bs.field_id = @p1
         AND bs.booking_date = @p2
         AND bs.slot_index IN (${slotPlaceholders})`,
      [input.fieldId, input.bookingDate, ...input.slotIndices]
    );

    const expiredBookingIds = [];

    for (const row of existingSlotsRes.rows) {
      const isExpiredTempLock =
        row.status === 'TEMP_LOCKED' &&
        row.hold_expires_at &&
        new Date(row.hold_expires_at).getTime() <= currentNow.getTime();

      if (isExpiredTempLock) {
        expiredBookingIds.push(row.booking_id);
      } else {
        throw new AppError(409, 'Khung giờ đã có người đặt hoặc đang được giữ tạm thời');
      }
    }

    if (expiredBookingIds.length > 0) {
      const uniqueExpiredIds = [...new Set(expiredBookingIds)];
      const expPlaceholders = uniqueExpiredIds.map((_, i) => `@p${i + 1}`).join(', ');
      await tx.query(
        `UPDATE bookings SET status = 'EXPIRED', updated_at = SYSUTCDATETIME()
         WHERE id IN (${expPlaceholders}) AND status = 'TEMP_LOCKED'`,
        uniqueExpiredIds
      );
      await tx.query(
        `DELETE FROM booking_slots WHERE booking_id IN (${expPlaceholders})`,
        uniqueExpiredIds
      );
    }
  }

  async function reserveSlots(tx, bookingId, input, slotStatus) {
    for (const slotIndex of input.slotIndices) {
      const activeSlotKey = `${input.fieldId}:${input.bookingDate}:${slotIndex}`;
      await tx.query(
        `INSERT INTO booking_slots (booking_id, field_id, booking_date, slot_index, status, active_slot_key)
         VALUES (@p1, @p2, @p3, @p4, @p5, @p6)`,
        [bookingId, input.fieldId, input.bookingDate, slotIndex, slotStatus, activeSlotKey]
      );
    }
  }

  async function createBooking(userId, rawBody) {
    const input = normalizeBookingInput(rawBody);

    try {
      return await runTx(async (tx) => {
        // Khóa dòng sân trong transaction SQL Server bằng WITH (UPDLOCK, ROWLOCK)
        const fieldRes = await tx.query(
          'SELECT id, name, status FROM fields WITH (UPDLOCK, ROWLOCK) WHERE id = @p1',
          [input.fieldId]
        );

        if (fieldRes.rows.length === 0) {
          throw new AppError(404, 'Không tìm thấy sân bóng');
        }
        const field = fieldRes.rows[0];
        if (field.status === 'MAINTENANCE') {
          throw new AppError(409, 'Sân đang bảo trì, không thể đặt');
        }

        // Tính giá hoàn toàn ở Backend trong cùng transaction (bỏ qua giá từ client).
        const rates = await pricingService.getFieldRates(input.fieldId, tx);
        const servicesCatalog = await pricingService.getServices(tx);
        const { bill, segments, serviceLines: preorderServiceLines } = buildBookingBill({
          rates,
          date: input.bookingDate,
          hour: input.startHour,
          minutes: input.minutes,
          extras: input.extras,
          servicesCatalog,
        });
        const { total, deposit } = bill;
        const { expectedBill } = input;
        if (expectedBill && (expectedBill.total !== total || expectedBill.deposit !== deposit)) {
          throw new AppError(409, 'Giá đã thay đổi. Hãy kiểm tra hóa đơn rồi xác nhận lại.', {
            code: 'PRICE_CHANGED',
            bill,
          });
        }
        const paid = 0;

        const currentNow = now();
        const { startUtcMs } = getBookingTimeBoundsUtc(input.bookingDate, input.startHour, input.minutes);
        // Cùng độ chính xác đến phút như lịch sân, sau khi lấy khóa sân.
        if (startUtcMs < Math.floor(currentNow.getTime() / 60000) * 60000) {
          throw new AppError(400, 'Không thể đặt sân vào ngày hoặc giờ đã qua');
        }
        // Quá giờ chưa trả sân: không nhận đơn vào ô hiện tại, vẫn cho đặt các ô tiếp theo.
        if (startUtcMs <= currentNow.getTime()) {
          const occupied = await tx.query(
            "SELECT TOP 1 id FROM bookings WHERE field_id = @p1 AND status = 'IN_USE'", [input.fieldId]);
          if (occupied.rows.length) throw new AppError(409, 'Khung giờ hiện tại vẫn có khách đang sử dụng sân');
        }
        await checkSlots(tx, input, currentNow);

        const isQr = input.paymentMethod === 'QR_TRANSFER';
        const bookingStatus = isQr ? 'TEMP_LOCKED' : 'PENDING_CONFIRMATION';
        const slotStatus = isQr ? 'TEMP_LOCKED' : 'BOOKED';
        const holdExpiresAt = isQr ? new Date(currentNow.getTime() + HOLD_MINUTES * 60 * 1000) : null;
        const code = generateBookingCode();

        const bookingRes = await tx.query(
          `INSERT INTO bookings (
             code, user_id, field_id, booking_date, start_hour, minutes, status, payment_method,
             hold_expires_at, contact_name, contact_phone, contact_email,
             original_total, deposit, total, paid, created_at, updated_at
           )
           OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                  INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                  INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                  INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                  INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                  INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                  INSERTED.created_at, INSERTED.updated_at
           VALUES (@p1, @p2, @p3, @p4, @p5, @p6, @p7, @p8, @p9, @p10, @p11, @p12, @p13, @p14, @p15, @p16, SYSUTCDATETIME(), SYSUTCDATETIME())`,
          [
            code,
            userId,
            input.fieldId,
            input.bookingDate,
            input.startHour,
            input.minutes,
            bookingStatus,
            input.paymentMethod,
            holdExpiresAt,
            input.contactName,
            input.contactPhone,
            input.contactEmail,
            total,
            deposit,
            total,
            paid,
          ]
        );

        const booking = bookingRes.rows[0];
        const insertedLines = [];
        for (const seg of segments) {
          await tx.query(
            `INSERT INTO dbo.booking_lines (booking_id, start_slot, slot_count, rate_index, unit_price, amount)
             VALUES (@p1, @p2, @p3, @p4, @p5, @p6)`,
            [booking.id, seg.startSlot, seg.slotCount, seg.rateIndex, seg.unitPrice, seg.amount]
          );
          insertedLines.push({
            start_slot: seg.startSlot,
            slot_count: seg.slotCount,
            rate_index: seg.rateIndex,
            unit_price: seg.unitPrice,
            amount: seg.amount,
          });
        }

        const insertedExtras = [];
        for (const line of preorderServiceLines) {
          const nameSnapshot = serviceNameFromLine(line);
          await tx.query(
            `INSERT INTO dbo.booking_extras (booking_id, service_id, name_snapshot, unit_price, quantity, phase)
             VALUES (@p1, @p2, @p3, @p4, @p5, 'PREORDER')`,
            [booking.id, line.serviceId, nameSnapshot, line.unitPrice, line.count]
          );
          insertedExtras.push({
            service_id: line.serviceId,
            name_snapshot: nameSnapshot,
            unit_price: line.unitPrice,
            quantity: line.count,
            phase: 'PREORDER',
          });
        }

        await reserveSlots(tx, booking.id, input, slotStatus);

        return formatBookingResponse(
          { ...booking, field_name: field.name ?? null },
          insertedLines,
          insertedExtras
        );
      });
    } catch (err) {
      if (isUniqueConstraintError(err)) {
        throw new AppError(409, 'Khung giờ đã có người đặt hoặc đang được giữ tạm thời');
      }
      throw err;
    }
  }

  async function processQrConfirmation(code, requester, rawRequestId, { isSimulation }) {
    if (isSimulation && process.env.NODE_ENV === 'production' && process.env.ENABLE_QR_SIMULATION !== 'true') {
      throw new AppError(403, 'Chức năng mô phỏng thanh toán QR đã bị tắt trên môi trường production');
    }

    const normalizedCode = normalizeCode(code);
    const { requestId, explicit } = parseRequestId(rawRequestId);

    return runTx(async (tx, markCommitted) => {
      const booking = await lockBookingByCode(tx, normalizedCode);

      if (isSimulation) {
        assertOwnerOrBookingCustomer(booking, requester);
      } else {
        assertRoleOwner(requester);
      }

      if (explicit) {
        const idem = await checkPaymentIdempotency(tx, booking, requestId, 'DEPOSIT');
        if (idem.matched) {
          return hydrateBookingRow(tx, booking);
        }
      }

      if (booking.status !== 'TEMP_LOCKED') {
        throw new AppError(409, 'Chỉ có thể xác nhận thanh toán QR cho đơn đang tạm giữ chỗ');
      }

      const currentNow = now();
      if (isTempHoldExpired(booking, currentNow)) {
        await tx.query(
          `UPDATE bookings
           SET status = 'EXPIRED', updated_at = SYSUTCDATETIME()
           WHERE id = @p1 AND status = 'TEMP_LOCKED'`,
          [booking.id]
        );
        await tx.query('DELETE FROM booking_slots WHERE booking_id = @p1', [booking.id]);
        await tx.commit();
        markCommitted();
        throw new AppError(409, 'Đơn đặt sân đã hết thời gian giữ chỗ QR');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const deposit = Number(booking.deposit ?? 0);
      const total = Number(booking.total ?? 0);
      const amount = deposit - prevPaid;

      if (amount < 0 || deposit > total) {
        throw new AppError(409, 'Trạng thái tiền cọc không hợp lệ');
      }

      if (amount > 0) {
        await insertPayment(tx, {
          bookingId: booking.id,
          kind: 'DEPOSIT',
          amount,
          method: 'QR_TRANSFER',
          recordedBy: requester.id,
          requestId,
        });
      }

      const nextPaid = prevPaid + amount;
      const updatedRes = await tx.query(
        `UPDATE bookings
         SET status = 'CONFIRMED', paid = @p2, hold_expires_at = NULL, updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextPaid]
      );
      await tx.query(`UPDATE booking_slots SET status = 'BOOKED' WHERE booking_id = @p1`, [
        booking.id,
      ]);

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function confirmQrPayment(code, requester, rawRequestId) {
    return processQrConfirmation(code, requester, rawRequestId, { isSimulation: false });
  }

  async function simulateQrPayment(code, requester, rawRequestId) {
    return processQrConfirmation(code, requester, rawRequestId, { isSimulation: true });
  }

  async function confirmBooking(code, requester) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);
      if (booking.status !== 'PENDING_CONFIRMATION') {
        throw new AppError(409, 'Chỉ có thể xác nhận đơn ở trạng thái chờ xác nhận');
      }

      const { endUtcMs } = getBookingTimeBoundsUtc(
        booking.booking_date,
        booking.start_hour,
        booking.minutes
      );
      if (endUtcMs <= now().getTime()) {
        throw new AppError(409, 'Không thể xác nhận đơn đã qua giờ kết thúc');
      }

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET status = 'CONFIRMED', updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id]
      );

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function recordDeposit(code, requester, body = {}, headerRequestId = null) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);
    const method = parsePaymentMethod(body?.paymentMethod ?? body?.method, 'AT_FIELD');
    const { requestId, explicit } = parseRequestId(headerRequestId ?? body?.requestId);

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);

      if (explicit) {
        const idem = await checkPaymentIdempotency(tx, booking, requestId, 'DEPOSIT');
        if (idem.matched) {
          return hydrateBookingRow(tx, booking);
        }
      }

      if (!['PENDING_CONFIRMATION', 'CONFIRMED'].includes(booking.status)) {
        throw new AppError(409, 'Chỉ có thể nhận cọc cho đơn chờ xác nhận hoặc đã xác nhận');
      }

      const { endUtcMs } = getBookingTimeBoundsUtc(
        booking.booking_date,
        booking.start_hour,
        booking.minutes
      );
      if (endUtcMs <= now().getTime()) {
        throw new AppError(409, 'Không thể nhận cọc cho đơn đã qua giờ kết thúc');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const deposit = Number(booking.deposit ?? 0);
      const total = Number(booking.total ?? 0);
      const amount = deposit - prevPaid;

      if (amount <= 0) {
        throw new AppError(409, 'Đơn đặt sân đã thu đủ tiền cọc');
      }
      const nextPaid = prevPaid + amount;
      if (nextPaid < 0 || nextPaid > total) {
        throw new AppError(409, 'Số tiền thanh toán vượt quá tổng hóa đơn');
      }

      await insertPayment(tx, {
        bookingId: booking.id,
        kind: 'DEPOSIT',
        amount,
        method,
        recordedBy: requester.id,
        requestId,
      });

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET paid = @p2, updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextPaid]
      );

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function checkInBooking(code, requester) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);
      if (booking.field_status === 'MAINTENANCE') {
        throw new AppError(409, 'Sân đang bảo trì, hãy mở lại sân trước khi nhận');
      }
      if (booking.status !== 'CONFIRMED') {
        throw new AppError(409, 'Chỉ có thể check-in đơn ở trạng thái đã xác nhận');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const deposit = Number(booking.deposit ?? 0);
      if (prevPaid < deposit) {
        throw new AppError(409, 'Đơn chưa thu đủ tiền cọc 30%, không thể nhận sân');
      }

      const currentNow = now();
      if (booking.booking_date !== getVietnamDateString(currentNow)) {
        throw new AppError(409, 'Chỉ được nhận sân đúng ngày chơi');
      }

      const { endUtcMs } = getBookingTimeBoundsUtc(
        booking.booking_date,
        booking.start_hour,
        booking.minutes
      );
      if (endUtcMs <= currentNow.getTime()) {
        throw new AppError(409, 'Đơn đã qua giờ kết thúc, không thể nhận sân');
      }

      const occupiedRes = await tx.query(
        `SELECT id FROM bookings WITH (UPDLOCK, ROWLOCK)
         WHERE field_id = @p1 AND status = 'IN_USE' AND id <> @p2`,
        [booking.field_id, booking.id]
      );
      if (occupiedRes.rows.length > 0) {
        throw new AppError(409, 'Sân đang có đơn khác ở trạng thái đang sử dụng');
      }

      // Chỉ giữ thêm các ô trống từ lúc nhận đến giờ đặt. Không thay đổi giá và thời lượng thuê.
      const opening = getBookingTimeBoundsUtc(booking.booking_date, OPEN_HOUR, 0).startUtcMs;
      const first = Math.max(0, Math.floor((currentNow.getTime() - opening) / 1800000));
      const bookedStart = Math.round((Number(booking.start_hour) - OPEN_HOUR) * 2);
      if (first < bookedStart) {
        const early = {
          fieldId: booking.field_id,
          bookingDate: booking.booking_date,
          slotIndices: Array.from({ length: bookedStart - first }, (_, i) => first + i),
        };
        await checkSlots(tx, early, currentNow);
        await reserveSlots(tx, booking.id, early, 'IN_USE');
      }

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET status = 'IN_USE', checked_in_at = SYSUTCDATETIME(), updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id]
      );
      await tx.query(`UPDATE booking_slots SET status = 'IN_USE' WHERE booking_id = @p1`, [
        booking.id,
      ]);

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function updateOnsiteExtras(code, requester, body = {}) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);
    const rawItems = body?.items === undefined ? [] : body.items;
    if (!Array.isArray(rawItems)) {
      throw new AppError(400, 'Danh sách dịch vụ phát sinh (items) phải là mảng');
    }

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);
      if (booking.status !== 'IN_USE' || booking.checked_out_at) {
        throw new AppError(409, 'Chỉ có thể cập nhật dịch vụ phát sinh khi đang sử dụng sân');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const currentTotal = Number(booking.total ?? 0);
      if (currentTotal > 0 && prevPaid >= currentTotal) {
        throw new AppError(409, 'Đơn đặt sân đã thanh toán đủ, không thể sửa dịch vụ phát sinh');
      }

      const servicesCatalog = await pricingService.getServices(tx);
      const onsiteLines = resolveExtras(rawItems, servicesCatalog, { allowZero: true });
      const originalTotal = Number(booking.original_total ?? 0);
      const onsiteTotal = onsiteLines.reduce((sum, line) => sum + line.cost, 0);
      const nextTotal = originalTotal + onsiteTotal;

      if (prevPaid > nextTotal) {
        throw new AppError(409, 'Không thể giảm dịch vụ khiến tổng hóa đơn thấp hơn số tiền đã thu');
      }

      await tx.query(`DELETE FROM dbo.booking_extras WHERE booking_id = @p1 AND phase = 'ON_SITE'`, [
        booking.id,
      ]);

      for (const line of onsiteLines) {
        const nameSnapshot = serviceNameFromLine(line);
        await tx.query(
          `INSERT INTO dbo.booking_extras (booking_id, service_id, name_snapshot, unit_price, quantity, phase)
           VALUES (@p1, @p2, @p3, @p4, @p5, 'ON_SITE')`,
          [booking.id, line.serviceId, nameSnapshot, line.unitPrice, line.count]
        );
      }

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET total = @p2, updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextTotal]
      );

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function checkOutBooking(code, requester) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);
      if (booking.status !== 'IN_USE') {
        throw new AppError(409, 'Chỉ có thể trả sân cho đơn đang sử dụng');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const total = Number(booking.total ?? 0);
      const nextStatus = prevPaid >= total ? 'COMPLETED' : 'PENDING_PAYMENT';

      const checkedInTime = booking.checked_in_at ? new Date(booking.checked_in_at).getTime() : 0;
      const currentNow = now();
      const checkedOutAt = new Date(Math.max(currentNow.getTime(), checkedInTime));

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET status = @p2, checked_out_at = @p3, updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextStatus, checkedOutAt]
      );
      // Nhả phần nhận sớm, giữ nguyên các ô khách đã thuê đến hết giờ.
      await tx.query('DELETE FROM booking_slots WHERE booking_id = @p1 AND slot_index < @p2',
        [booking.id, Math.round((Number(booking.start_hour) - OPEN_HOUR) * 2)]);
      await tx.query("UPDATE booking_slots SET status = 'BOOKED' WHERE booking_id = @p1", [booking.id]);

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function collectPayment(code, requester, body = {}, headerRequestId = null) {
    assertRoleOwner(requester);
    const normalizedCode = normalizeCode(code);
    const method = parsePaymentMethod(body?.paymentMethod ?? body?.method, 'AT_FIELD');
    const { requestId, explicit } = parseRequestId(headerRequestId ?? body?.requestId);

    return runTx(async (tx) => {
      const booking = await lockBookingByCode(tx, normalizedCode);

      if (explicit) {
        const idem = await checkPaymentIdempotency(tx, booking, requestId, 'BALANCE');
        if (idem.matched) {
          return hydrateBookingRow(tx, booking);
        }
      }

      if (booking.status !== 'PENDING_PAYMENT') {
        throw new AppError(409, 'Chỉ có thể thu nốt tiền cho đơn ở trạng thái chờ thanh toán');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const total = Number(booking.total ?? 0);
      const amount = total - prevPaid;

      if (amount <= 0) {
        throw new AppError(409, 'Đơn đặt sân đã thanh toán đủ');
      }

      await insertPayment(tx, {
        bookingId: booking.id,
        kind: 'BALANCE',
        amount,
        method,
        recordedBy: requester.id,
        requestId,
      });

      const nextPaid = prevPaid + amount;
      const updatedRes = await tx.query(
        `UPDATE bookings
         SET paid = @p2, status = 'COMPLETED', updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextPaid]
      );

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  async function cancelBooking(code, requester, body = {}, headerRequestId = null) {
    const normalizedCode = normalizeCode(code);
    const reason = parseCancelReason(body);
    const { requestId, explicit } = parseRequestId(headerRequestId ?? body?.requestId);

    return runTx(async (tx, markCommitted) => {
      const booking = await lockBookingByCode(tx, normalizedCode);
      assertOwnerOrBookingCustomer(booking, requester);

      if (explicit) {
        const idem = await checkPaymentIdempotency(tx, booking, requestId, 'REFUND');
        if (idem.matched) {
          return hydrateBookingRow(tx, booking);
        }
      }

      const currentNow = now();
      if (isTempHoldExpired(booking, currentNow)) {
        await tx.query(
          `UPDATE bookings
           SET status = 'EXPIRED', updated_at = SYSUTCDATETIME()
           WHERE id = @p1 AND status = 'TEMP_LOCKED'`,
          [booking.id]
        );
        await tx.query('DELETE FROM booking_slots WHERE booking_id = @p1', [booking.id]);
        await tx.commit();
        markCommitted();
        throw new AppError(409, 'Đơn đặt sân đã hết thời gian giữ chỗ QR');
      }

      if (!['TEMP_LOCKED', 'PENDING_CONFIRMATION', 'CONFIRMED'].includes(booking.status)) {
        throw new AppError(409, 'Không thể hủy đơn ở trạng thái hiện tại');
      }

      const prevPaid = Number(booking.paid ?? 0);
      const total = Number(booking.total ?? 0);
      const isOwner = requester?.role === 'OWNER';

      if (!isOwner) {
        const { startUtcMs } = getBookingTimeBoundsUtc(
          booking.booking_date,
          booking.start_hour,
          booking.minutes
        );
        if (startUtcMs <= currentNow.getTime()) {
          throw new AppError(409, 'Không thể hủy đơn khi đã đến hoặc qua giờ chơi');
        }
        if (prevPaid > 0) {
          throw new AppError(409, 'Đơn đã thu tiền cọc, vui lòng liên hệ quản lý để hủy và hoàn tiền');
        }
      } else if (total > 0 && prevPaid >= total) {
        throw new AppError(409, 'Không thể hủy đơn đã thanh toán toàn bộ');
      }

      let nextPaid = prevPaid;
      if (isOwner && prevPaid > 0) {
        const refundMethod = parsePaymentMethod(
          body?.paymentMethod ?? body?.method ?? booking.payment_method,
          'AT_FIELD'
        );
        await insertPayment(tx, {
          bookingId: booking.id,
          kind: 'REFUND',
          amount: prevPaid,
          method: refundMethod,
          recordedBy: requester.id,
          requestId,
        });
        nextPaid = 0;
      }

      const updatedRes = await tx.query(
        `UPDATE bookings
         SET status = 'CANCELLED', paid = @p2, cancel_reason = @p3, hold_expires_at = NULL, updated_at = SYSUTCDATETIME()
         OUTPUT INSERTED.id, INSERTED.code, INSERTED.user_id, INSERTED.field_id,
                INSERTED.booking_date, INSERTED.start_hour, INSERTED.minutes,
                INSERTED.status, INSERTED.payment_method, INSERTED.hold_expires_at,
                INSERTED.cancel_reason, INSERTED.contact_name, INSERTED.contact_phone,
                INSERTED.contact_email, INSERTED.original_total, INSERTED.deposit,
                INSERTED.total, INSERTED.paid, INSERTED.checked_in_at, INSERTED.checked_out_at,
                INSERTED.created_at, INSERTED.updated_at
         WHERE id = @p1`,
        [booking.id, nextPaid, reason]
      );
      await tx.query('DELETE FROM booking_slots WHERE booking_id = @p1', [booking.id]);

      return hydrateBookingRow(tx, { ...updatedRes.rows[0], field_name: booking.field_name });
    });
  }

  return {
    createBooking,
    quoteBooking,
    getBookingByCode,
    listBookings,
    getMyBookings,
    confirmQrPayment,
    simulateQrPayment,
    confirmBooking,
    recordDeposit,
    checkInBooking,
    updateOnsiteExtras,
    checkOutBooking,
    collectPayment,
    cancelBooking,
  };
}

export const bookingService = createBookingService();
