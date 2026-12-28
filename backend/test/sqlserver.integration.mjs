// Chạy riêng từ thư mục backend: node --env-file=.env test/sqlserver.integration.mjs
// Bảng tạm dùng chung giữa các kết nối trong bài test. SQL Server dọn khi đóng pool.
// Chỉ đọc cấu trúc và danh mục sân, không chép đơn hay thông tin tài khoản.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { seedCatalog } from '../prisma/seedCatalog.js';
import { createApp } from '../src/app.js';
import { sql, parseSqlServerUrl } from '../src/config/db.js';
import { createBookingService } from '../src/services/booking.service.js';
import { createFieldService } from '../src/services/field.service.js';
import { pricingService } from '../src/services/pricing.service.js';
import { createStatsService } from '../src/services/stats.service.js';
import { SqlServerBookingStore } from '../../worker/src/stores/sqlServerStore.js';

const prefix = '##vnua_' + randomUUID().replaceAll('-', '') + '_';
const pool = new sql.ConnectionPool(parseSqlServerUrl(process.env.DATABASE_URL));
const tables = ['fields', 'field_rates', 'services', 'bookings', 'booking_slots',
  'booking_lines', 'booking_extras', 'payments', 'maintenance_windows'];
const tablePattern = new RegExp('\\b(?:dbo\\.)?(' + tables.join('|') + ')\\b', 'gi');
function isolatedSql(text) {
  const isolated = text.replace(tablePattern, prefix + '$1');
  for (const match of isolated.matchAll(/\b(?:INSERT INTO|UPDATE|DELETE FROM)\s+(\S+)/gi)) {
    assert.ok(match[1].startsWith(prefix), 'Chỉ cho ghi vào bảng tạm');
  }
  return isolated;
}

function executor(connection) {
  return {
    async query(text, args = []) {
      const request = connection.request();
      args.forEach((arg, i) => request.input('p' + (i + 1), arg));
      const result = await request.query(isolatedSql(text));
      return { rows: result.recordset || [] };
    },
  };
}

const db = executor(pool);
function txFactory() {
  const tx = pool.transaction();
  return { ...executor(tx), begin: () => tx.begin(), commit: () => tx.commit(), rollback: () => tx.rollback() };
}

class TemporaryRequest extends sql.Request {
  query(text) { return super.query(isolatedSql(text)); }
}

let now = new Date('2030-01-15T09:00:00+07:00');
const date = '2030-01-15';
const bookingService = createBookingService(txFactory, { db, now: () => now });
const fieldService = createFieldService(db, txFactory, () => now.getTime());
const statsService = createStatsService({ db, now: () => now.getTime() });
const worker = new SqlServerBookingStore(pool, { Transaction: sql.Transaction, Request: TemporaryRequest });
const owner = { id: 1, role: 'OWNER' };
const customer = { id: 2, role: 'CUSTOMER' };
const conflict = { statusCode: 409 };
const body = { fieldId: 1, date, hour: 10, minutes: 60, contactName: 'Test',
  contactPhone: '0900000000', paymentMethod: 'AT_FIELD' };
const states = async () => (await fieldService.getScheduleMatrix(date)).fields[0].slots.map(s => s.state);
let server;
try {
  await pool.connect();
  for (const name of tables) {
    const filter = name === 'fields' ? 'id = 1' : name === 'field_rates' ? 'field_id = 1' : '1 = 0';
    await pool.request().batch(`SELECT * INTO ${prefix}${name} FROM dbo.${name} WHERE ${filter}`);
  }
  await pool.request().batch(`
    CREATE UNIQUE INDEX slot_key ON ${prefix}booking_slots(active_slot_key) WHERE active_slot_key IS NOT NULL;
    CREATE UNIQUE INDEX payment_key ON ${prefix}payments(request_id);`);
  assert.equal((await fieldService.listFields()).length, 1, 'Thiếu sân A1');
  await db.query("UPDATE fields SET status = 'AVAILABLE' WHERE id = 1");
  await db.query("INSERT INTO services (name, unit_price, is_active) VALUES (N'Nước uống', 10000, 1)");
  const serviceId = (await db.query('SELECT id FROM services')).rows[0].id;

  process.env.JWT_SECRET = randomUUID();
  const app = createApp({ bookingService, fieldService, statsService });
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const api = 'http://127.0.0.1:' + server.address().port + '/api';
  // Tăng giá dịch vụ sau bước báo giá, chỉ trong danh mục tạm của bài test.
  const selection = { ...body, extras: [{ serviceId, count: 2 }] };
  const { bill } = await pricingService.quote({ ...selection, executor: db });
  const expectedBill = { total: bill.total, deposit: bill.deposit };
  await db.query('UPDATE services SET unit_price = 15000 WHERE id = @p1', [serviceId]);
  for (const paymentMethod of ['AT_FIELD', 'QR_TRANSFER']) {
    await assert.rejects(bookingService.createBooking(2, { ...selection, paymentMethod, expectedBill }), err => {
      assert.equal(err.statusCode, 409);
      assert.equal(err.errors.code, 'PRICE_CHANGED');
      assert.equal(err.errors.bill.total, bill.total + 10000);
      assert.equal(err.errors.bill.deposit, bill.deposit + 3000);
      return true;
    });
  }
  for (const table of ['bookings', 'booking_lines', 'booking_extras', 'booking_slots', 'payments']) {
    assert.equal((await db.query(`SELECT COUNT(*) AS n FROM ${table}`)).rows[0].n, 0, table);
  }
  await db.query('UPDATE services SET unit_price = 10000 WHERE id = @p1', [serviceId]);
  // Kiểm tra GET /api/pricing/quote và POST /api/bookings/quote đọc trực tiếp DB tạm.
  const quoteGetRes = await fetch(`${api}/pricing/quote?fieldId=1&date=${date}&hour=10&minutes=60`);
  assert.equal(quoteGetRes.status, 200);
  const quoteGetBody = await quoteGetRes.json();
  assert.equal(quoteGetBody.data.bill.total, 200000);
  const quotePostRes = await fetch(`${api}/bookings/quote`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fieldId: 1,
      date,
      hour: 10,
      minutes: 60,
      extras: [{ serviceId, count: 2, price: 1, name: 'Fake' }],
    }),
  });
  assert.equal(quotePostRes.status, 200);
  assert.equal((await quotePostRes.json()).data.bill.total, 220000);
  console.log('OK Changed service price: no booking, slot or payment before reconfirmation.');

  const responses = await Promise.all(Array.from({ length: 10 }, async (_, index) => {
    const token = jwt.sign({ sub: index + 2, role: 'CUSTOMER' }, process.env.JWT_SECRET);
    const response = await fetch(api + '/bookings', {
      method: 'POST', body: JSON.stringify({ ...body, hour: 16, paymentMethod: 'QR_TRANSFER' }),
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
    });
    const result = await response.json();
    return { status: response.status, ...result };
  }));
  assert.deepEqual(responses.map(r => r.status).sort(), [201, ...Array(9).fill(409)]);
  const held = responses.find(r => r.status === 201).data;
  assert.equal((await db.query('SELECT id FROM bookings')).rows.length, 1);
  assert.equal((await states())[20], 5);
  assert.equal(new Date(held.holdExpiresAt).getTime() - now.getTime(), 600000);
  now = new Date(now.getTime() + 601000);
  const expired = await worker.releaseExpiredTempLocked(now, 'Test');
  assert.equal(expired.expiredCount, 1);
  assert.equal(expired.releasedSlotKeys.length, 2);
  assert.equal((await states())[20], 0);
  console.log('OK 10 HTTP requests: 1 created, 9 conflicts. Worker released both slots after QR expiry.');

  const qr = await bookingService.createBooking(2, { ...body, hour: 16, paymentMethod: 'QR_TRANSFER' });
  const paid = await bookingService.simulateQrPayment(qr.code, customer);
  assert.equal(paid.payments[0].amount, paid.deposit);
  await assert.rejects(bookingService.getBookingByCode(qr.code, { ...customer, id: 3 }), { statusCode: 403 });
  const refund = await bookingService.cancelBooking(qr.code, owner, { reason: 'Test' });
  assert.deepEqual(refund.payments.map(p => p.kind), ['DEPOSIT', 'REFUND']);
  assert.equal(refund.payments[1].amount, paid.deposit);
  assert.equal((await states())[20], 0);
  console.log('OK Rebooking, QR deposit, access control and cancellation with refund.');

  const earlier = await bookingService.createBooking(3, { ...body, hour: 9.5 });
  const later = await bookingService.createBooking(2, { ...body, hour: 11 });
  await bookingService.confirmBooking(later.code, owner);
  await bookingService.recordDeposit(later.code, owner, { paymentMethod: 'AT_FIELD' });
  await assert.rejects(bookingService.checkInBooking(later.code, owner), conflict);
  await bookingService.cancelBooking(earlier.code, owner);
  await bookingService.cancelBooking(later.code, owner);
  const order = await bookingService.createBooking(2, body);
  await bookingService.confirmBooking(order.code, owner);
  await bookingService.recordDeposit(order.code, owner, { paymentMethod: 'AT_FIELD' });
  await fieldService.updateField(1, { maintenance: true }, owner.id);
  await fieldService.updateField(1, { maintenance: true }, owner.id);
  assert.deepEqual((await states()).slice(7, 10), [2, 1, 1]);
  await assert.rejects(bookingService.createBooking(3, { ...body, hour: 13 }), conflict);
  await assert.rejects(bookingService.checkInBooking(order.code, owner), conflict);
  await fieldService.updateField(1, { maintenance: false }, owner.id);
  const windows = (await db.query('SELECT * FROM maintenance_windows')).rows;
  assert.equal(windows.length, 1);
  assert.ok(windows[0].ends_at > windows[0].starts_at);
  await bookingService.checkInBooking(order.code, owner);
  assert.deepEqual((await states()).slice(6, 10), [3, 3, 3, 3]);
  await assert.rejects(bookingService.createBooking(3, { ...body, hour: 9.5 }), conflict);
  await assert.rejects(fieldService.updateField(1, { maintenance: true }, owner.id), conflict);
  const extra = await bookingService.updateOnsiteExtras(order.code, owner, { items: [{ serviceId, count: 2 }] });
  assert.equal(extra.total, order.total + 20000);
  now = new Date(date + 'T11:00:00+07:00');
  const overrun = await fieldService.getScheduleMatrix(date);
  assert.equal(overrun.fields[0].overdue, true);
  assert.deepEqual((await states()).slice(10, 12), [3, 0]);
  await assert.rejects(bookingService.createBooking(3, { ...body, hour: 11 }), conflict);
  const upcoming = await bookingService.createBooking(3, { ...body, hour: 11.5 });
  await bookingService.cancelBooking(upcoming.code, owner);
  now = new Date(date + 'T11:15:00+07:00');
  assert.deepEqual((await states()).slice(10, 12), [3, 0]);
  const checkout = await bookingService.checkOutBooking(order.code, owner);
  assert.equal(checkout.status, 'PENDING_PAYMENT');
  assert.equal((await fieldService.getScheduleMatrix(date)).fields[0].overdue, undefined);
  assert.deepEqual((await states()).slice(7, 12), [4, 4, 4, 4, 0]);
  const done = await bookingService.collectPayment(order.code, owner, { paymentMethod: 'AT_FIELD' });
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual(done.payments.map(p => p.kind), ['DEPOSIT', 'BALANCE']);
  assert.equal(done.paid, extra.total);
  const receipt = await bookingService.getBookingByCode(order.code, customer);
  assert.deepEqual(receipt.payments, done.payments);
  const report = await statsService.getStats({ from: '2020-01-01', to: '2040-12-31', role: 'OWNER' });
  assert.equal(report.summary.collectedRevenue, done.total);
  assert.equal(report.summary.projectedRevenue, done.total);
  assert.equal(report.summary.outstandingAmount, 0);
  console.log('OK Maintenance, early check-in, overtime, extras, cash, payment history, stats.');

  const unpaid = await bookingService.createBooking(2, { ...body, hour: 12 });
  const deposited = await bookingService.createBooking(3, { ...body, hour: 13 });
  await bookingService.recordDeposit(deposited.code, owner, { paymentMethod: 'AT_FIELD' });
  const stats = () => statsService.getStats({ from: date, to: date, role: 'OWNER' });
  const waiting = (await stats()).summary;
  assert.equal(waiting.pendingBookings, 2);
  assert.equal(waiting.totalSlotsBooked, 2);
  assert.equal(waiting.projectedRevenue, done.total + unpaid.total + deposited.total);
  now = new Date(date + 'T14:00:00+07:00');
  const afterDeadline = (await stats()).summary;
  assert.equal(afterDeadline.pendingBookings, 1);
  assert.equal(afterDeadline.projectedRevenue, done.total + deposited.total);
  const result = await worker.releaseExpiredTempLocked(now, 'Test');
  assert.deepEqual(result.expiredCodes, [unpaid.code]);
  const expiredOrder = await bookingService.getBookingByCode(unpaid.code, owner);
  assert.equal(expiredOrder.status, 'EXPIRED');
  assert.equal(expiredOrder.remaining, 0);
  assert.equal(expiredOrder.bill.remaining, 0);
  const history = await bookingService.getMyBookings(customer.id);
  assert.deepEqual(history.find(row => row.code === order.code), receipt);
  assert.deepEqual(history.find(row => row.code === unpaid.code), expiredOrder);
  assert.ok(history.every(row => row.userId === customer.id));
  const protectedOrder = await bookingService.getBookingByCode(deposited.code, owner);
  assert.equal(protectedOrder.status, 'PENDING_CONFIRMATION');
  assert.equal(protectedOrder.paid, deposited.deposit);
  const lazy = await bookingService.createBooking(3, { ...body, hour: 15 });
  now = new Date(date + 'T16:00:00+07:00');
  const expiredList = await bookingService.listBookings({ date, status: 'EXPIRED' }, owner);
  assert.ok(expiredList.some(row => row.code === lazy.code));
  assert.ok(expiredList.every(row => row.status === 'EXPIRED' && row.remaining === 0));

  const shared = await bookingService.createBooking(customer.id, { ...body, hour: 17 });
  now = new Date(date + 'T18:00:00+07:00');
  const views = await Promise.all([owner, customer].map(user =>
    bookingService.getBookingByCode(shared.code, user)
  ));
  assert.equal(views[0].status, 'EXPIRED');
  assert.deepEqual(views[0], views[1]);
  console.log('OK Pending orders, expiry, deposit protection, API and Worker.');

  await db.query('UPDATE services SET unit_price = 12000, is_active = 0 WHERE id = @p1', [serviceId]);
  await seedCatalog(db);
  await seedCatalog(db);
  assert.equal((await fieldService.listFields()).length, 3);
  const services = (await db.query('SELECT id, unit_price, is_active FROM services')).rows;
  assert.equal(services.length, 3);
  const water = services.find(row => row.id === serviceId);
  assert.equal(water.unit_price, 12000);
  assert.equal(water.is_active, false);
  console.log('OK Repeat seed, three fields, three services, unchanged custom price and status.');

  // Kiểm tra luồng legacy /api/schedule/slots/lock -> GET /api/schedule & /api/fields/schedule -> /unlock
  const legacyDate = '2030-01-16';
  const legacyToken = jwt.sign({ sub: customer.id, role: 'CUSTOMER' }, process.env.JWT_SECRET);
  const lockRes = await fetch(api + '/schedule/slots/lock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + legacyToken },
    body: JSON.stringify({
      courtId: 1,
      date: legacyDate,
      slotId: 'slot-19',
      contactName: 'Legacy User',
      contactPhone: '0900000001',
    }),
  });
  assert.equal(lockRes.status, 201);
  const lockedOrder = (await lockRes.json()).data;
  assert.equal(lockedOrder.status, 'TEMP_LOCKED');

  const legacySched1 = (await (await fetch(`${api}/schedule?date=${legacyDate}&courtId=1`)).json()).data;
  const matrixSched1 = (await (await fetch(`${api}/fields/schedule?date=${legacyDate}`)).json()).data;
  assert.equal(legacySched1.courts[0].slots[13].status, 'LOCKED');
  assert.equal(matrixSched1.fields[0].slots[26].state, 5);

  const unlockRes = await fetch(api + '/schedule/slots/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + legacyToken },
    body: JSON.stringify({ code: lockedOrder.code }),
  });
  assert.equal(unlockRes.status, 200);
  assert.equal((await unlockRes.json()).data.status, 'CANCELLED');

  const legacySched2 = (await (await fetch(`${api}/schedule?date=${legacyDate}&courtId=1`)).json()).data;
  const matrixSched2 = (await (await fetch(`${api}/fields/schedule?date=${legacyDate}`)).json()).data;
  assert.equal(legacySched2.courts[0].slots[13].status, 'AVAILABLE');
  assert.equal(matrixSched2.fields[0].slots[26].state, 0);
  console.log('OK Legacy /schedule/slots lock -> schedule & matrix sync -> unlock.');
} finally {
  server?.close();
  await pool.close();
}
