/**
 * ResFlow HQ — ทะเบียนสาขาและการจับคู่
 *
 * หน้า HQ (ล็อกอิน)
 *   GET  /api/hq/branches                    รายชื่อ + สถานะซิงก์
 *   POST /api/hq/branches { code, name }     เพิ่มสาขา (ยังไม่จับคู่)
 *   POST /api/hq/branches/:id/pair-code      ออกรหัสจับคู่ 8 ตัว อายุ 15 นาที (แสดงครั้งเดียว)
 *   POST /api/hq/branches/:id/unpair         ยกเลิก token — สาขาส่งข้อมูลไม่ได้จนกว่าจะจับคู่ใหม่
 *
 * สาขา (ไม่ต้องล็อกอิน ใช้รหัส)
 *   POST /pair/v1 { code, branchId, name }   → { token, code, name }  (token แสดงครั้งเดียว)
 */
'use strict';
const { ApiError, handle, sha256, randomToken, pairCode, rateLimit } = require('../lib');
const { requireUser } = require('./auth');

const PAIR_MIN = 15;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** สาขาออนไลน์ = ติดต่อเข้ามาใน 90 วินาทีล่าสุด (รอบ long-poll ยาวสุด 25 วิ + เผื่อ) */
function toBranch(r) {
    const seen = r.last_seen_at ? new Date(r.last_seen_at) : null;
    return {
        id: r.id, code: r.code, name: r.name, branchId: r.branch_id,
        paired: !!r.token_hash, pairedAt: r.paired_at,
        online: !!(seen && Date.now() - seen.getTime() < 90000),
        lastSeenAt: r.last_seen_at, lastPushAt: r.last_push_at, lastPullAt: r.last_pull_at,
        outboxPending: r.outbox_pending, agentVersion: r.agent_version, active: r.active,
    };
}

function registerBranches(app, { db }) {
    app.get('/api/hq/branches', handle(async (req) => {
        await requireUser(db, req);
        const r = await db.query('SELECT * FROM hq_branch ORDER BY code');
        return { branches: r.rows.map(toBranch) };
    }));

    app.post('/api/hq/branches', handle(async (req) => {
        await requireUser(db, req, ['OWNER', 'ADMIN']);
        const b = req.body || {};
        const code = String(b.code || '').trim().toUpperCase();
        const name = String(b.name || '').trim();
        if (!/^[A-Z0-9_]{2,16}$/.test(code)) throw new ApiError(400, 'รหัสสาขาใช้ A–Z 0–9 _ ยาว 2–16 ตัว เช่น SIAM');
        if (!name) throw new ApiError(400, 'ต้องระบุชื่อสาขา');
        try {
            const r = await db.query('INSERT INTO hq_branch (code, name) VALUES ($1, $2) RETURNING *', [code, name.slice(0, 80)]);
            return toBranch(r.rows[0]);
        } catch (err) {
            if (err.code === '23505') throw new ApiError(409, `มีสาขารหัส ${code} อยู่แล้ว`);
            throw err;
        }
    }));

    /** ที่อยู่ HQ ที่สาขากรอกได้ — เปิดหน้านี้ผ่าน localhost ให้สลับเป็น IP วงแลนของเครื่อง (สาขาเครื่องอื่นเข้า localhost ไม่ได้) */
    function reachableUrl(req) {
        const origin = (req.headers['x-forwarded-proto'] || req.protocol) + '://' + req.headers.host;
        const m = /^(https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.exec(origin);
        if (!m) return origin;
        const os = require('os');
        const ips = Object.entries(os.networkInterfaces())
            .filter(([n]) => !/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|docker|vmnet|Bluetooth/i.test(n))
            .flatMap(([, l]) => l || [])
            .filter((i) => i.family === 'IPv4' && !i.internal && !i.address.startsWith('169.254.'))
            .map((i) => i.address)
            .sort((x, y) => (y.startsWith('192.168.') ? 1 : 0) - (x.startsWith('192.168.') ? 1 : 0));
        return ips.length ? `${m[1]}://${ips[0]}${m[3] || ''}` : origin;
    }

    app.post('/api/hq/branches/:id/pair-code', handle(async (req) => {
        await requireUser(db, req, ['OWNER', 'ADMIN']);
        const code = pairCode(8);
        const r = await db.query(
            `UPDATE hq_branch SET pair_code_hash = $2, pair_expires_at = now() + interval '${PAIR_MIN} minutes'
              WHERE id = $1 AND active RETURNING code, name`, [req.params.id, sha256(code)]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบสาขา');
        return { pairCode: code, expiresInMin: PAIR_MIN, branchCode: r.rows[0].code, hqUrl: reachableUrl(req) };
    }));

    app.post('/api/hq/branches/:id/unpair', handle(async (req) => {
        await requireUser(db, req, ['OWNER', 'ADMIN']);
        const r = await db.query('UPDATE hq_branch SET token_hash = NULL WHERE id = $1 RETURNING id', [req.params.id]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบสาขา');
    }));

    /**
     * สาขาจับคู่ด้วยรหัส — ผูก uuid ของสาขาเข้ากับทะเบียน แล้วคืน token
     * จับคู่ซ้ำได้ (เปลี่ยนเครื่องแม่ข่าย) แต่ต้องเป็น uuid เดิม — กันเอาสาขาหนึ่งไปทับอีกสาขา
     */
    app.post('/pair/v1', handle(async (req) => {
        rateLimit('pair:' + req.ip, 10);
        const b = req.body || {};
        const code = String(b.code || '').trim().toUpperCase();
        const branchId = String(b.branchId || '');
        if (!/^[A-Z0-9]{8}$/.test(code)) throw new ApiError(400, 'รหัสจับคู่ต้องเป็น 8 ตัวอักษร');
        if (!UUID.test(branchId)) throw new ApiError(400, 'branchId ไม่ถูกต้อง');

        return db.tx(async (c) => {
            const r = await c.query(
                `SELECT * FROM hq_branch WHERE pair_code_hash = $1 AND pair_expires_at > now() AND active FOR UPDATE`,
                [sha256(code)]);
            const br = r.rows[0];
            if (!br) throw new ApiError(401, 'รหัสจับคู่ไม่ถูกต้องหรือหมดอายุ — ขอรหัสใหม่จากหน้า HQ');
            if (br.branch_id && br.branch_id !== branchId) {
                throw new ApiError(409, `สาขา ${br.code} ผูกกับเครื่องแม่ข่ายของสาขาอื่นอยู่แล้ว`);
            }
            const other = await c.query('SELECT code FROM hq_branch WHERE branch_id = $1 AND id <> $2', [branchId, br.id]);
            if (other.rows.length) throw new ApiError(409, `เครื่องนี้จับคู่เป็นสาขา ${other.rows[0].code} อยู่แล้ว`);

            const token = randomToken(32);
            await c.query(
                `UPDATE hq_branch SET branch_id = $2, token_hash = $3, pair_code_hash = NULL, pair_expires_at = NULL,
                        paired_at = now(), last_seen_at = now() WHERE id = $1`,
                [br.id, branchId, sha256(token)]);
            return { token, code: br.code, name: br.name };
        });
    }));
}

module.exports = { registerBranches, toBranch };
