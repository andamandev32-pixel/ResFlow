/**
 * ResFlow HQ — การเชื่อมต่อฐานข้อมูลส่วนกลาง
 * ใช้ .env ที่รากโปรเจกต์ร่วมกับสาขา แต่ตัวแปรขึ้นต้น HQ_ แยกกัน
 * (ตอนพัฒนาอยู่ container เดียวกัน ฐานคนละก้อน: resflow_hq)
 */
'use strict';
const path = require('path');
const { Pool } = require('pg');
const { loadEnv } = require('../../../api/src/env');

loadEnv(process.env.HQ_ENV_FILE || path.resolve(__dirname, '..', '..', '..', '.env'));

function makePool(database) {
    const pool = new Pool({
        host: process.env.HQ_PGHOST || process.env.PGHOST || '127.0.0.1',
        port: parseInt(process.env.HQ_PGPORT || process.env.PGPORT || '5435', 10),
        database: database || process.env.HQ_PGDATABASE || 'resflow_hq',
        user: process.env.HQ_PGUSER || process.env.PGUSER || 'resflow',
        password: process.env.HQ_PGPASSWORD || process.env.PGPASSWORD || 'resflow_dev',
        max: 20,                         // long-poll ของสาขาไม่ถือการเชื่อมต่อ — รอใน Node ไม่ใช่ในฐาน
        idleTimeoutMillis: 30000,
        options: '-c timezone=Asia/Bangkok',
    });
    pool.on('error', (err) => console.error('[hq-db] idle client error:', err.message));
    return pool;
}

/** ห่อ pool ให้มี query/tx เหมือนฝั่งสาขา */
function wrap(pool) {
    return {
        pool,
        query: (text, params) => pool.query(text, params),
        async tx(fn) {
            const c = await pool.connect();
            try {
                await c.query('BEGIN');
                const out = await fn(c);
                await c.query('COMMIT');
                return out;
            } catch (err) {
                try { await c.query('ROLLBACK'); } catch { /* */ }
                throw err;
            } finally { c.release(); }
        },
        async waitReady(tries = 30) {
            for (let i = 1; i <= tries; i++) {
                try { await pool.query('SELECT 1'); return true; } catch (err) {
                    if (i === tries) throw err;
                    await new Promise((r) => setTimeout(r, 1000));
                }
            }
            return false;
        },
    };
}

module.exports = { makePool, wrap };
