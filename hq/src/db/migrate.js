/**
 * ResFlow HQ — ตัวรัน migration (แบบเดียวกับ api/src/db/migrate.js)
 *   node src/db/migrate.js            รันที่ยังไม่เคยรัน
 *   node src/db/migrate.js --reset    ล้าง schema แล้วรันใหม่ (dev เท่านั้น)
 * ไฟล์ที่รันแล้วห้ามแก้ — checksum ไม่ตรง = หยุดทันที
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.resolve(__dirname, '..', '..', 'db', 'migrations');
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);

async function migrate(db, opts) {
    opts = opts || {};
    await db.waitReady();
    if (opts.reset) await db.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
    await db.query(`CREATE TABLE IF NOT EXISTS schema_migration (
        name text PRIMARY KEY, checksum text NOT NULL, ran_at timestamptz NOT NULL DEFAULT now())`);
    const done = new Map((await db.query('SELECT name, checksum FROM schema_migration')).rows.map((r) => [r.name, r.checksum]));
    const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql')).sort();
    let applied = 0;
    for (const name of files) {
        const sql = fs.readFileSync(path.join(DIR, name), 'utf8');
        const sum = sha(sql);
        if (done.has(name)) {
            if (done.get(name) !== sum) throw new Error(`MIGRATION ${name} ถูกแก้หลังจากรันไปแล้ว — สร้างไฟล์ใหม่แทน`);
            continue;
        }
        await db.tx(async (c) => {
            await c.query(sql);
            await c.query('INSERT INTO schema_migration (name, checksum) VALUES ($1, $2)', [name, sum]);
        });
        if (!opts.quiet) console.log('  ✓ ' + name);
        applied++;
    }
    return applied;
}

if (require.main === module) {
    const { makePool, wrap } = require('./pool');
    const db = wrap(makePool());
    migrate(db, { reset: process.argv.includes('--reset') })
        .then((n) => { console.log(n ? `รัน migration ${n} ไฟล์` : 'ฐาน HQ เป็นรุ่นล่าสุดแล้ว'); return db.pool.end(); })
        .catch((err) => { console.error(err.message); process.exit(1); });
}

module.exports = { migrate };
