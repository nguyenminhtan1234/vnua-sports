// Chạy từ thư mục gốc repo. Chỉ --setup được phép tạo cấu trúc.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const backend = fileURLToPath(new URL('../backend/', import.meta.url));
const requireBackend = createRequire(new URL('../backend/package.json', import.meta.url));
const database = 'vnua_sports';
const expected = ['users', 'fields', 'bookings', 'booking_slots', 'field_rates',
  'services', 'booking_lines', 'booking_extras', 'payments', 'maintenance_windows'];

async function setup(config, sql, cli) {
  async function connect(name) {
    return new sql.ConnectionPool({ ...config, database: name, requestTimeout: 60000 }).connect();
  }

  const master = await connect('master');
  try {
    await master.request().batch("IF DB_ID(N'vnua_sports') IS NULL CREATE DATABASE [vnua_sports]");
  } finally {
    await master.close();
  }

  const pool = await connect(database);
  try {
    const tables = async () => (await pool.request().query(
      "SELECT name FROM sys.tables WHERE schema_id = SCHEMA_ID('dbo') AND is_ms_shipped = 0"
    )).recordset.map(row => row.name);
    const current = await tables();
    if (current.length === 0) {
      // Sinh DDL từ schema gốc chỉ khi chưa có bảng. Không dùng db push trên DB có dữ liệu.
      const ddl = execFileSync(process.execPath, [cli, 'migrate', 'diff', '--from-empty',
        '--to-schema-datamodel', 'prisma/schema.prisma', '--script'], { cwd: backend, encoding: 'utf8' });
      await pool.request().batch(ddl);
    } else if (!expected.slice(0, 4).every(name => current.includes(name))) {
      throw new Error('Thiếu bảng gốc. Hãy kiểm tra database hiện có trước khi tiếp tục.');
    }

    const upgrade = readFileSync(new URL('./03_vnua_sports_booking.sql', import.meta.url), 'utf8');
    await pool.request().batch(upgrade.replace(/^\uFEFF/, ''));
    const after = await tables();
    const missing = expected.filter(name => !after.includes(name));
    if (missing.length) throw new Error('Thiếu bảng ' + missing.join(', '));
    console.log('Đã kiểm tra đủ 10 bảng. Mở bằng lệnh node database/studio.mjs');
  } finally {
    await pool.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--setup')) {
    throw new Error('Cách dùng: node database/studio.mjs [--setup]');
  }
  process.chdir(backend);
  const cli = requireBackend.resolve('prisma/build/index.js');
  requireBackend('dotenv').config();
  const { parseSqlServerUrl, sql } = await import('../backend/src/config/db.js');
  const config = parseSqlServerUrl(process.env.DATABASE_URL);
  if (!['localhost', '127.0.0.1'].includes(config.server) || config.database !== database) {
    throw new Error('Chỉ hỗ trợ database vnua_sports trên máy cục bộ. Kiểm tra DATABASE_URL trong backend/.env.');
  }
  if (args[0] === '--setup') return setup(config, sql, cli);

  const schema = fileURLToPath(new URL('./vnua-view.prisma', import.meta.url));
  const result = spawnSync(process.execPath, [cli, 'studio', '--schema', schema,
    '--hostname', '127.0.0.1', '--port', '5557', '--browser', 'none'], { stdio: 'inherit' });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
}

main().catch(error => {
  console.error(error.code === 'MODULE_NOT_FOUND' ? 'Hãy chạy npm ci --prefix backend từ thư mục gốc.' : error.message);
  process.exitCode = 1;
});
