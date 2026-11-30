/**
 * ResFlow — จับคู่สาขากับ HQ
 *   CLI: npm run hq:pair -- --url https://hq.example.com --code ABCD2345
 *   หรือหน้าภาพรวม (ผู้จัดการ) → POST /api/sync/pair
 * สำเร็จแล้ว resync ทั้งฐานขึ้นไปครั้งแรกอัตโนมัติ
 */
'use strict';
const { hqFetch, HqError } = require('./hq-client');
const { resync } = require('./resync');

async function pairWithHq({ query, tx }, { url, code }) {
    url = String(url || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\/[^\s]+$/.test(url)) throw new HqError(400, 'ที่อยู่ HQ ต้องขึ้นต้นด้วย http:// หรือ https://');
    if (!/^https:\/\//.test(url) && !/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(url)
        && process.env.RF_HQ_ALLOW_HTTP !== '1') {
        // token เดินทางไปกับทุกคำขอ — ข้ามอินเทอร์เน็ตแบบไม่เข้ารหัสไม่ได้
        throw new HqError(400, 'HQ ต้องเป็น https:// (ทดสอบในเครื่องใช้ http://localhost ได้)');
    }
    const node = (await query('SELECT * FROM rf_node')).rows[0];
    if (!node) throw new HqError(409, 'ฐานนี้ยังไม่ผูกกับสาขา');
    const br = (await query('SELECT name_th FROM branch WHERE id = $1', [node.branch_id])).rows[0] || {};

    const res = await hqFetch({ hq_url: url }, 'POST', '/pair/v1',
        { code: String(code || '').trim().toUpperCase(), branchId: node.branch_id, name: br.name_th || '' });

    const counts = await tx(async (c) => {
        await c.query(
            `UPDATE rf_node SET hq_url = $1, hq_token = $2, hq_branch_code = $3, hq_paired_at = now(),
                    hq_config_rev = 0, hq_last_error = NULL`, [url, res.token, res.code]);
        return resync(c, node.branch_id);
    });
    return { branchCode: res.code, name: res.name, queued: Object.values(counts).reduce((a, b) => a + b, 0) };
}

if (require.main === module) {
    const { query, tx, pool } = require('../db/pool');
    const arg = (k) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
    pairWithHq({ query, tx }, { url: arg('url'), code: arg('code') })
        .then((r) => { console.log(`จับคู่เป็นสาขา ${r.branchCode} (${r.name}) แล้ว · เตรียมส่งข้อมูล ${r.queued} แถวขึ้น HQ`); return pool.end(); })
        .catch((err) => { console.error('จับคู่ไม่สำเร็จ:', err.message); process.exit(1); });
}

module.exports = { pairWithHq };
