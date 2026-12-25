import dotenv from '../backend/node_modules/dotenv/lib/main.js';
import { query, getPool } from '../backend/src/config/db.js';

dotenv.config({ path: 'D:/Projects/vnua-sports/backend/.env' });

const t = await query("SELECT TABLE_NAME FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME");
const c = await query("SELECT COLUMN_NAME, DATA_TYPE, CHARACTER_MAXIMUM_LENGTH, IS_NULLABLE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME = 'fields' ORDER BY ORDINAL_POSITION");
const f = await query('SELECT * FROM fields ORDER BY id ASC');
console.log('TABLES:', JSON.stringify(t.rows));
console.log('FIELDS_COLS:', JSON.stringify(c.rows));
console.log('FIELDS_ROWS:', JSON.stringify(f.rows));
const pool = await getPool();
await pool.close();
