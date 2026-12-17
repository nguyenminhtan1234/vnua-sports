import { BOOKING_STATUS } from '../constants.js';

const EXPIRE_AND_RELEASE_SQL = `
WITH expired AS (
  UPDATE bookings
  SET status = $1,
      cancel_reason = $2,
      updated_at = NOW()
  WHERE status = $3
    AND hold_expires_at IS NOT NULL
    AND hold_expires_at < $4
  RETURNING id, code
),
released AS (
  UPDATE booking_slots
  SET active_slot_key = NULL
  WHERE booking_id IN (SELECT id FROM expired)
    AND active_slot_key IS NOT NULL
  RETURNING active_slot_key
)
SELECT
  COALESCE((SELECT json_agg(code ORDER BY id) FROM expired), '[]'::json) AS expired_codes,
  COALESCE((SELECT json_agg(active_slot_key) FROM released), '[]'::json) AS released_slot_keys;
`;

/**
 * Store PostgreSQL thực thi CTE nguyên tử trong 1 transaction:
 * chỉ hủy đơn `TEMP_LOCKED` có `hold_expires_at < cutoff` và giải phóng đúng các slot thuộc đơn đó.
 */
export class PostgresBookingStore {
  constructor(pool) {
    this.pool = pool;
  }

  static async createFromEnv(connectionString = process.env.DATABASE_URL) {
    if (!connectionString) {
      throw new Error('DATABASE_URL is required when STORE_MODE=postgres');
    }
    const { Pool } = await import('pg');
    const pool = new Pool({ connectionString });
    return new PostgresBookingStore(pool);
  }

  async releaseExpiredTempLocked(cutoff, cancelReason) {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(EXPIRE_AND_RELEASE_SQL, [
        BOOKING_STATUS.EXPIRED,
        cancelReason,
        BOOKING_STATUS.TEMP_LOCKED,
        cutoff.toISOString(),
      ]);
      await client.query('COMMIT');

      const row = rows[0] ?? { expired_codes: [], released_slot_keys: [] };
      const expiredCodes = Array.isArray(row.expired_codes) ? row.expired_codes : [];
      const releasedSlotKeys = Array.isArray(row.released_slot_keys) ? row.released_slot_keys : [];

      return {
        expiredCount: expiredCodes.length,
        expiredCodes,
        releasedSlotKeys,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async close() {
    await this.pool.end();
  }
}
