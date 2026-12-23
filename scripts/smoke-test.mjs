/**
 * Smoke test kiểm tra nhanh sau khi khởi động / go-live VNUA Sports.
 * Dùng:
 *   node scripts/smoke-test.mjs
 *   node scripts/smoke-test.mjs --url http://localhost:3000
 *   BASE_URL=http://localhost node scripts/smoke-test.mjs
 */

const urlArgIdx = process.argv.indexOf('--url');
const rawBaseUrl =
  (urlArgIdx !== -1 && process.argv[urlArgIdx + 1]) ||
  process.env.BASE_URL ||
  'http://127.0.0.1:3000';
const baseUrl = rawBaseUrl.replace(/\/+$/, '');
const testOrigin = process.env.TEST_ORIGIN || 'http://localhost:64444';

const results = [];

function record(name, ok, detail) {
  results.push({ name, ok, detail });
  const icon = ok ? 'PASS' : 'FAIL';
  console.log(`[${icon}] ${name}: ${detail}`);
}

async function run() {
  console.log(`Running VNUA Sports smoke test against: ${baseUrl}`);

  // 1. Trang chủ Frontend
  try {
    const res = await fetch(`${baseUrl}/`);
    const html = await res.text();
    const ok = res.status === 200 && /VNUA/i.test(html);
    record('GET / (Frontend home)', ok, `HTTP ${res.status}, contains VNUA=${/VNUA/i.test(html)}`);
  } catch (err) {
    record('GET / (Frontend home)', false, err.message);
  }

  // 2. API Healthcheck
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    const body = await res.json().catch(() => null);
    const ok = res.status === 200 && body?.success === true;
    const checks = body?.data?.checks ? JSON.stringify(body.data.checks) : 'n/a';
    record('GET /api/health', ok, `HTTP ${res.status}, status=${body?.data?.status || 'ok'}, checks=${checks}`);
  } catch (err) {
    record('GET /api/health', false, err.message);
  }

  // 3. CORS preflight cho /api/auth/login
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'OPTIONS',
      headers: {
        Origin: testOrigin,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'Content-Type',
      },
    });
    const allowOrigin = res.headers.get('access-control-allow-origin');
    const ok = (res.status === 200 || res.status === 204) && (allowOrigin === testOrigin || allowOrigin === '*');
    record(
      'OPTIONS /api/auth/login (CORS)',
      ok,
      `HTTP ${res.status}, access-control-allow-origin=${allowOrigin || 'missing'}`
    );
  } catch (err) {
    record('OPTIONS /api/auth/login (CORS)', false, err.message);
  }

  // 4. Endpoint đăng nhập tồn tại (không 404)
  try {
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'smoke-check@vnua.edu.vn', password: 'invalid-password' }),
    });
    const contentType = res.headers.get('content-type') || '';
    const ok = res.status !== 404 && contentType.includes('application/json');
    record(
      'POST /api/auth/login (route wired)',
      ok,
      `HTTP ${res.status}, content-type=${contentType}`
    );
  } catch (err) {
    record('POST /api/auth/login (route wired)', false, err.message);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nSummary: ${results.length - failed.length}/${results.length} passed.`);
  if (failed.length > 0) {
    process.exitCode = 1;
  }
}

run();
