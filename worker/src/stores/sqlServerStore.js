import { BOOKING_STATUS } from '../constants.js';

function parseSqlServerUrl(url) {
  if (!url) {
    throw new Error('DATABASE_URL is required when STORE_MODE=sqlserver');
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

/**
 * Store SQL Server thực thi nguyên tử trong 1 transaction:
 * chỉ hủy đơn `TEMP_LOCKED` có `hold_expires_at < cutoff` và giải phóng đúng các slot thuộc đơn đó.
 */
export class SqlServerBookingStore {
  constructor(pool, sql) {
    this.pool = pool;
    this.sql = sql;
  }

  static async createFromEnv(connectionString = process.env.DATABASE_URL) {
    const sqlModule = await import('mssql');
    const sql = sqlModule.default || sqlModule;
    const config = parseSqlServerUrl(connectionString);
    const pool = await new sql.ConnectionPool(config).connect();
    return new SqlServerBookingStore(pool, sql);
  }

  async releaseExpiredTempLocked(cutoff, cancelReason) {
    const tx = new this.sql.Transaction(this.pool);
    await tx.begin();
    try {
      const expireReq = new this.sql.Request(tx);
      expireReq.input('expiredStatus', BOOKING_STATUS.EXPIRED);
      expireReq.input('cancelReason', cancelReason);
      expireReq.input('tempLockedStatus', BOOKING_STATUS.TEMP_LOCKED);
      expireReq.input('cutoff', cutoff);

      const expiredRes = await expireReq.query(`
        UPDATE bookings
        SET status = @expiredStatus,
            cancel_reason = @cancelReason,
            updated_at = GETDATE()
        OUTPUT INSERTED.id, INSERTED.code
        WHERE status = @tempLockedStatus
          AND hold_expires_at IS NOT NULL
          AND hold_expires_at < @cutoff;
      `);

      const expiredRows = expiredRes.recordset || [];
      if (expiredRows.length === 0) {
        await tx.commit();
        return {
          expiredCount: 0,
          expiredCodes: [],
          releasedSlotKeys: [],
        };
      }

      const expiredIds = expiredRows.map((r) => r.id);
      const releaseReq = new this.sql.Request(tx);
      const placeholders = expiredIds.map((id, i) => {
        const paramName = `id${i}`;
        releaseReq.input(paramName, id);
        return `@${paramName}`;
      });

      const releasedRes = await releaseReq.query(`
        UPDATE booking_slots
        SET active_slot_key = NULL
        OUTPUT DELETED.active_slot_key
        WHERE booking_id IN (${placeholders.join(', ')})
          AND active_slot_key IS NOT NULL;
      `);

      await tx.commit();

      const expiredCodes = expiredRows.map((r) => r.code);
      const releasedSlotKeys = (releasedRes.recordset || []).map((r) => r.active_slot_key);

      return {
        expiredCount: expiredCodes.length,
        expiredCodes,
        releasedSlotKeys,
      };
    } catch (error) {
      await tx.rollback();
      throw error;
    }
  }

  async close() {
    await this.pool.close();
  }
}
