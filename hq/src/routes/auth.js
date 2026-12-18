/**
 * ResFlow HQ — เข้าสู่ระบบส่วนกลาง (แยกจากผู้ใช้ของสาขา)
 *   POST /api/hq/login { username, password }  · POST /api/hq/logout · GET /api/hq/me
 *   POST /api/hq/password { current, next }  — เปลี่ยนรหัสของตัวเอง
 * session token อยู่ใน cookie httpOnly · ฐานเก็บแค่ sha256
 */
'use strict';
const { ApiError, handle, sha256, randomToken, rateLimit } = require('../lib');

const COOKIE = 'rf_hq';
const TTL_H = 12;
const MIN_PASSWORD = 4;           // เท่ากับ tools/create-user — ถ้าเปิด HQ ออกอินเทอร์เน็ต ควรตั้งรหัสยาวกว่านี้

async function currentUser(db, req) {
    const t = req.cookies && req.cookies[COOKIE];
    if (!t) return null;
    const r = await db.query(
        `SELECT u.id, u.username, u.name, u.role FROM hq_session s JOIN hq_user u ON u.id = s.user_id
          WHERE s.token_hash = $1 AND s.expires_at > now() AND u.active`, [sha256(t)]);
    return r.rows[0] || null;
}

/** ต้องล็อกอิน · role: ต้องเป็นบทบาทใดบทบาทหนึ่ง (ไม่ใส่ = ใครก็ได้ที่ล็อกอิน) */
async function requireUser(db, req, roles) {
    const u = await currentUser(db, req);
    if (!u) throw new ApiError(401, 'กรุณาเข้าสู่ระบบส่วนกลาง');
    if (roles && !roles.includes(u.role)) throw new ApiError(403, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
    return u;
}

function registerAuth(app, { db, argon2: injected }) {
    // ส่ง argon2 เข้ามาได้ — เทสต์ที่รันสาขากับ HQ ในโปรเซสเดียวต้องใช้ native module ชุดเดียว
    // (โหลดสองชุดจาก node_modules ต่างที่ ทำให้ argon2 พังแบบสุ่ม) · ใช้งานจริงแยกโปรเซสอยู่แล้ว
    const argon2 = injected || require('argon2');
    app.post('/api/hq/login', handle(async (req, reply) => {
        rateLimit('login:' + req.ip, 20);
        const b = req.body || {};
        const r = await db.query('SELECT * FROM hq_user WHERE username = $1 AND active', [String(b.username || '').trim()]);
        const u = r.rows[0];
        const ok = u ? await argon2.verify(u.password_hash, String(b.password || '')) : (await argon2.hash('dummy'), false);
        if (!ok) throw new ApiError(401, 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
        const token = randomToken();
        await db.query(`INSERT INTO hq_session (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${TTL_H} hours')`,
            [sha256(token), u.id]);
        reply.setCookie(COOKIE, token, {
            path: '/', httpOnly: true, sameSite: 'lax', maxAge: TTL_H * 3600,
            secure: String(process.env.HQ_PUBLIC_URL || '').startsWith('https://'),
        });
        return { id: u.id, username: u.username, name: u.name, role: u.role };
    }));

    app.post('/api/hq/logout', handle(async (req, reply) => {
        const t = req.cookies && req.cookies[COOKIE];
        if (t) await db.query('DELETE FROM hq_session WHERE token_hash = $1', [sha256(t)]);
        reply.clearCookie(COOKIE, { path: '/' });
    }));

    app.post('/api/hq/password', handle(async (req) => {
        const me = await requireUser(db, req);
        rateLimit('password:' + me.id, 10);
        const b = req.body || {};
        const next = String(b.next || '');
        const r = await db.query('SELECT password_hash FROM hq_user WHERE id = $1', [me.id]);
        if (!await argon2.verify(r.rows[0].password_hash, String(b.current || ''))) {
            throw new ApiError(400, 'รหัสผ่านเดิมไม่ถูกต้อง');    // ไม่ใช้ 401 — หน้าเว็บจะเด้งไปล็อกอิน
        }
        if (next.length < MIN_PASSWORD) throw new ApiError(400, `รหัสผ่านใหม่ต้องยาวอย่างน้อย ${MIN_PASSWORD} ตัว`);
        await db.query('UPDATE hq_user SET password_hash = $2 WHERE id = $1', [me.id, await argon2.hash(next)]);
        // เครื่องอื่นที่ล็อกอินค้างไว้หลุดหมด เครื่องนี้อยู่ต่อ
        await db.query('DELETE FROM hq_session WHERE user_id = $1 AND token_hash <> $2', [me.id, sha256(req.cookies[COOKIE])]);
        return { ok: true };
    }));

    app.get('/api/hq/me', handle(async (req) => {
        const u = await currentUser(db, req);
        if (!u) throw new ApiError(401, 'ยังไม่ได้เข้าสู่ระบบ');
        return u;
    }));
}

module.exports = { registerAuth, requireUser, currentUser };
