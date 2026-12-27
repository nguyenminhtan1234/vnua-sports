// Chạy bằng node --test với thư viện playwright và Chrome. Không gửi đơn mới.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const baseURL = process.env.WEB_URL || 'http://localhost:3000';
const email = process.env.TEST_CUSTOMER_EMAIL;
const password = process.env.TEST_CUSTOMER_PASSWORD;

test('A1: trang chủ, lịch chung, chi tiết, báo giá và xác nhận', async (t) => {
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage({ baseURL, timezoneId: 'America/Los_Angeles', viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const date = new Date(Date.now() + 7 * 3600000 + 14 * 86400000).toISOString().slice(0, 10);

  if (email && password) {
    const login = await page.request.post('/api/auth/login', { data: { email, password } });
    assert.equal(login.status(), 200);
    const { accessToken, user } = (await login.json()).data;
    assert.equal(user.role, 'CUSTOMER');
    await page.addInitScript(({ token, origin }) => {
      if (location.origin === origin) sessionStorage.setItem('vnuaToken', token);
    }, { token: accessToken, origin: new URL(baseURL).origin });
  }

  await page.goto('/');
  await page.locator('#cards .card').first().waitFor();
  await page.locator('#date').fill(date);
  await page.locator('#date').dispatchEvent('change');
  await page.locator('#cards a[href*="field=1&"]').first().click();
  await page.waitForURL('**/schedule.html?**');
  const row = page.locator('#grid tbody tr').first();
  await row.waitFor();
  const response = await page.request.get('/api/fields/schedule?date=' + date);
  const { fields } = (await response.json()).data;
  const { slots } = fields.find(field => field.id === 1);
  assert.equal(await row.locator('button.state0').count(), slots.filter(s => s.state === 0).length);
  const start = slots.findIndex((slot, i) => slot.state === 0 && slots[i+1]?.state === 0);
  assert.ok(start >= 0, 'Cần ít nhất một giờ trống ở A1');
  const slot = i => row.locator('button[data-hour="' + slots[i].hour + '"]');
  await slot(start).click();
  if (await page.locator('#continue').isDisabled()) await slot(start + 1).click();
  await page.locator('#continue').click();
  await page.waitForURL('**/field-detail.html?**');
  await page.locator('#rent p').first().waitFor();
  assert.equal(new URL(page.url()).searchParams.get('date'), date);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);

  if (email && password) {
    // Giả lập tải lịch chậm để kiểm tra dữ liệu khách nhập trước khi báo giá sẵn sàng.
    let resume;
    const waiting = new Promise(resolve => { resume = resolve; });
    await page.route('**/api/fields/schedule?*', async route => {
      await waiting;
      await route.continue();
    }, { times: 1 });
    await page.locator('a.button[data-keep]').click();
    await page.locator('#phone').fill('0900000000');
    assert.ok(await page.locator('[form="contact"]').isDisabled());
    resume();
    const extra = page.locator('#extras input').first();
    await extra.waitFor();
    assert.equal(await page.locator('#phone').inputValue(), '0900000000');
    await extra.fill('1');
    await page.locator('[form="contact"]').click();
    await page.waitForURL('**/payment.html?**');
    await page.locator('[form="method"]:enabled').waitFor();
    const amounts = await page.locator('#summary .bill b').allTextContents();
    const [total, deposit] = amounts.slice(-2).map(value => Number(value.replace(/\D/g, '')));
    assert.ok(total > 0);
    assert.equal(deposit, Math.round(total * 0.3));
  }
  // Một lịch mất kết nối không được hiển thị các ô trống giả.
  await page.route('**/api/fields/schedule?*', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.goto('/pages/schedule.html?date=' + date);
  await page.getByText(/Chưa tải được lịch/).waitFor();
  assert.equal(await page.locator('#grid button.state0').count(), 0);
  await page.unroute('**/api/fields/schedule?*');
  await page.locator('#refreshGrid').click();
  await page.locator('#grid tbody tr').first().waitFor();

  if (email && password) {
    // Chỉ giả lập phản hồi đọc phiếu, không hủy đơn thật.
    await page.route('**/api/bookings/VNUA-TEST', route => route.fulfill({ json: {
      success: true, data: {
        code: 'VNUA-TEST', date, hour: 10, minutes: 60, fieldName: 'A1', status: 'CANCELLED',
        paymentMethod: 'QR_TRANSFER', paid: 0, cancelReason: 'Đổi lịch',
        bill: { total: 200000, deposit: 60000, lines: [] },
        payments: ['DEPOSIT', 'REFUND'].map((kind, index) => ({
          kind, method: 'QR_TRANSFER', amount: 60000, occurredAt: date + 'T0' + index + ':00:00Z',
        })),
      },
    } }));
    await page.goto('/pages/payment.html?code=VNUA-TEST');
    await page.getByText('Lịch sử giao dịch').waitFor();
    assert.match(await page.locator('#summary').innerText(), /-60\.000đ/);
    assert.match(await page.locator('#paymentInfo').innerText(), /Đổi lịch/);
    assert.equal(await page.locator('#qrDemo').isVisible(), false);
    await page.goto('/pages/admin.html');
    await page.waitForURL('**/my-bookings.html');
  }
  await page.route('**/api/fields', route => route.fulfill({ status: 503, json: { success: false } }));
  await page.goto('/');
  await page.locator('#cards .card').first().waitFor();
  assert.deepEqual(await page.locator('#cards h3').allTextContents(),
    ['Sân 7 người - A1', 'Sân 5 người - B1', 'Sân 11 người - C1']);
  assert.deepEqual(errors, []);
});
