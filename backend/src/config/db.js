import sql from 'mssql';

let poolPromise;

/**
 * Chuyển đổi DATABASE_URL dạng Prisma SQL Server (`sqlserver://host:port;database=...;user=...;password=...`)
 * sang config object của thư viện `mssql`.
 */
export function parseSqlServerUrl(url) {
  if (!url) {
    throw new Error('DATABASE_URL is not configured');
  }

  if (!url.toLowerCase().startsWith('sqlserver://')) {
    return url;
  }

  const body = url.slice('sqlserver://'.length);
  const parts = body.split(';').filter(Boolean);
  const hostPart = parts.shift() || 'localhost:1433';
  const [server, portStr] = hostPart.split(':');

  const config = {
    server: server || 'localhost',
    port: portStr ? Number(portStr) : 1433,
    options: {
      encrypt: true,
      trustServerCertificate: true,
    },
  };

  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim().toLowerCase();
    const val = part.slice(eqIdx + 1).trim();

    if (key === 'database') config.database = val;
    else if (key === 'user' || key === 'username') config.user = val;
    else if (key === 'password') config.password = val;
    else if (key === 'encrypt') config.options.encrypt = val.toLowerCase() === 'true';
    else if (key === 'trustservercertificate') {
      config.options.trustServerCertificate = val.toLowerCase() === 'true';
    }
  }

  return config;
}

export async function getPool() {
  if (!poolPromise) {
    const config = parseSqlServerUrl(process.env.DATABASE_URL);
    const pool = new sql.ConnectionPool(config);
    poolPromise = pool.connect().catch((err) => {
      poolPromise = null;
      throw err;
    });
  }
  return poolPromise;
}

/**
 * Thực thi truy vấn T-SQL với tham số vị trí (`@p1`, `@p2`, ...)
 * và trả về `{ rows }` để thống nhất interface với các service.
 */
export async function query(text, params = [], executor = null) {
  const target = executor || (await getPool());
  const request = target.request();
  params.forEach((value, index) => {
    request.input(`p${index + 1}`, value);
  });
  const result = await request.query(text);
  return {
    rows: result.recordset || [],
    rowsAffected: result.rowsAffected || [],
  };
}

export { sql };
