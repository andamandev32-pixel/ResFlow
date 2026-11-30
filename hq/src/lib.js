/**
 * ResFlow HQ — ตัวช่วยร่วมของทุก route
 */
'use strict';
const crypto = require('crypto');

class ApiError extends Error {
    constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}

/** ห่อ handler: ApiError → status + ข้อความไทย · อย่างอื่น → 500 แบบไม่เผยรายละเอียด */
const handle = (fn) => async (req, reply) => {
    try {
        const out = await fn(req, reply);
        return out === undefined ? { ok: true } : out;
    } catch (err) {
        if (err instanceof ApiError) {
            reply.code(err.status);
            return Object.assign({ error: err.message }, err.data || {});
        }
        req.log.error(err);
        reply.code(500);
        return { error: 'ระบบส่วนกลางขัดข้อง' };
    }
};

const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const randomToken = (bytes) => crypto.randomBytes(bytes || 32).toString('base64url');

/** รหัสจับคู่อ่านง่าย — ตัด 0/O/1/I/L ที่สับสนเวลาพิมพ์จากหน้าจอ */
function pairCode(len) {
    const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const b = crypto.randomBytes(len || 8);
    return Array.from(b, (x) => A[x % A.length]).join('');
}

/**
 * ยืนยันตัวสาขาจาก Authorization: Bearer <token>
 * token เก็บเป็น sha256 — เทียบด้วย lookup ตรง (hash ยาวพอไม่ต้องกลัว timing)
 */
async function branchAuth(db, req) {
    const h = req.headers.authorization || '';
    const m = /^Bearer\s+(\S{20,200})$/.exec(h);
    if (!m) throw new ApiError(401, 'ต้องยืนยันตัวสาขา');
    const r = await db.query(
        `UPDATE hq_branch SET last_seen_at = now(), agent_version = COALESCE($2, agent_version)
          WHERE token_hash = $1 AND active RETURNING *`,
        [sha256(m[1]), String(req.headers['x-rf-agent'] || '').slice(0, 40) || null]);
    if (!r.rows.length) throw new ApiError(401, 'token ของสาขาไม่ถูกต้องหรือถูกยกเลิกแล้ว — จับคู่ใหม่');
    return r.rows[0];
}

/** จำกัดอัตราแบบง่ายในหน่วยความจำ (หน้าต่าง 1 นาที) — พอสำหรับ HQ เครื่องเดียว */
const buckets = new Map();
function rateLimit(key, max) {
    const now = Date.now();
    let b = buckets.get(key);
    if (!b || now - b.t > 60000) { b = { t: now, n: 0 }; buckets.set(key, b); }
    if (++b.n > max) throw new ApiError(429, 'เรียกถี่เกินไป ลองใหม่ในอีกสักครู่');
    if (buckets.size > 20000) for (const [k, v] of buckets) if (now - v.t > 60000) buckets.delete(k);
}

module.exports = { ApiError, handle, sha256, randomToken, pairCode, branchAuth, rateLimit };
