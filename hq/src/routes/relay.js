/**
 * ResFlow HQ — ช่องทาง relay: คลาวด์ฝากงานให้สาขาผ่านการเชื่อมออกของสาขาเอง (สาขาอยู่หลัง NAT)
 *
 * สาขา
 *   GET  /relay/v1/wait?timeout=25   long-poll — คืนทันทีถ้ามีงาน ไม่งั้นรอได้สูงสุด 25 วิ
 *   POST /relay/v1/answer/:id        ส่งผลของคำขอ HTTP กลับ
 *   POST /relay/v1/ack { ids }       ยืนยันว่ารับเหตุการณ์ Beam แล้ว
 *
 * ภายนอก
 *   POST /webhooks/beam              Beam แจ้งผลการจ่าย (ตรวจ X-Beam-Signature)
 *   GET|POST /r/:code/api/t/...      มือถือลูกค้าเปิดใบ QR ผ่านคลาวด์ → ส่งต่อให้สาขาทำแล้วตอบกลับ
 *
 * งาน HTTP อยู่ในหน่วยความจำ (ลูกค้ารอไม่เกิน 10 วิ ไม่มีประโยชน์จะเก็บ) · เหตุการณ์ Beam ลงฐาน
 * ⚠️ HQ เครื่องเดียวเท่านั้น — ถ้าวันหนึ่งขยายหลายเครื่องต้องย้ายคิวนี้ไป Redis/LISTEN-NOTIFY
 */
'use strict';
const crypto = require('crypto');
const { ApiError, handle, branchAuth, rateLimit } = require('../lib');
const { verifyWebhook } = require('../../../shared/rf-beam-signature');

const WAIT_MAX = 25000;
const HTTP_TIMEOUT = 10000;
// เส้นทางที่มือถือเรียกผ่านคลาวด์ได้ — รายการเดียวกับที่สาขาใช้ตรวจซ้ำ
const { relayAllowed: allowed } = require('../../../shared/rf-relay-paths');

function createHub(opts) {
    const waiters = new Map();      // branch uuid → { resolve, timer }
    const queues = new Map();       // branch uuid → [job]
    const pending = new Map();      // job id → { resolve, timer }
    const lastWait = new Map();     // branch uuid → ms ที่สาขาติดต่อช่องนี้ล่าสุด (เริ่มรอ/รอเสร็จ)
    // สาขาที่เพิ่งรอเสร็จจะกลับมารอใหม่ในไม่กี่มิลลิวินาที (หรือหลังทำงานรอบก่อนเสร็จ) — ช่วงนั้นยังถือว่าออนไลน์
    // งานที่เข้ามาช่วงนั้นเข้าคิวรอรอบถัดไป · เงียบเกินช่วงนี้ = ออฟไลน์ ตอบ 503 ทันทีไม่ให้ลูกค้ารอ
    const grace = (opts && opts.graceMs) || 30000;

    function wake(b) {
        const w = waiters.get(b);
        if (!w) return;
        lastWait.set(b, Date.now());
        waiters.delete(b);
        clearTimeout(w.timer);
        const q = queues.get(b) || [];
        queues.set(b, []);
        w.resolve(q);
    }
    return {
        wait(b, ms) {
            lastWait.set(b, Date.now());
            const q = queues.get(b) || [];
            if (q.length) { queues.set(b, []); return Promise.resolve(q); }
            const old = waiters.get(b);
            if (old) { clearTimeout(old.timer); old.resolve([]); }     // คำขอเก่าของสาขาเดียวกัน (เน็ตหลุดแล้วต่อใหม่)
            return new Promise((resolve) => {
                const timer = setTimeout(() => { waiters.delete(b); lastWait.set(b, Date.now()); resolve([]); }, ms);
                waiters.set(b, { resolve, timer });
            });
        },
        push(b, job) { (queues.get(b) || queues.set(b, []).get(b)).push(job); wake(b); },
        wake,
        broadcast(job) { for (const b of [...waiters.keys()]) this.push(b, job); },
        /** สาขารับงานได้ไหม — กำลังรออยู่ หรือเพิ่งติดต่อไม่เกินช่วงผ่อนผัน (กำลังทำงานรอบก่อน/กำลังต่อใหม่) */
        listening(b) { return waiters.has(b) || Date.now() - (lastWait.get(b) || 0) < grace; },
        waiting(b) { return waiters.has(b); },
        request(b, job) {
            const id = 'h' + crypto.randomBytes(9).toString('base64url');
            return new Promise((resolve) => {
                const timer = setTimeout(() => {
                    pending.delete(id);
                    resolve({ status: 504, body: { error: 'ร้านตอบช้า ลองใหม่อีกครั้ง' } });
                }, HTTP_TIMEOUT);
                pending.set(id, { resolve, timer, branch: b });
                this.push(b, Object.assign({ id, kind: 'HTTP' }, job));
            });
        },
        answer(b, id, res) {
            const p = pending.get(id);
            if (!p || p.branch !== b) return false;          // สาขาหนึ่งตอบแทนคำขอของอีกสาขาไม่ได้
            pending.delete(id);
            clearTimeout(p.timer);
            p.resolve(res);
            return true;
        },
    };
}

function registerRelay(app, ctx) {
    const { db } = ctx;
    const hub = ctx.hub = createHub({ graceMs: parseInt(process.env.HQ_RELAY_GRACE_MS, 10) || 30000 });
    ctx.hooks.onConfigChange = () => hub.broadcast({ kind: 'CONFIG' });

    /** เหตุการณ์ Beam ที่ค้างของสาขานี้ + จับคู่สาขาให้เหตุการณ์ที่ยังไม่รู้สาขา */
    async function beamEvents(br) {
        await db.query(
            `UPDATE relay_event e SET branch_id = m.branch_id
               FROM mirror m
              WHERE e.branch_id IS NULL AND e.delivered_at IS NULL AND m.entity = 'payment_charge'
                AND (m.entity_id = e.payload ->> 'referenceId' OR m.payload ->> 'provider_ref' = e.payload ->> 'chargeId')`);
        const r = await db.query(
            `UPDATE relay_event SET attempts = attempts + 1
              WHERE id IN (SELECT id FROM relay_event WHERE branch_id = $1 AND delivered_at IS NULL
                             AND created_at > now() - interval '1 day' ORDER BY id LIMIT 20)
              RETURNING id, payload`, [br.branch_id]);
        return r.rows.map((x) => ({ id: 'b' + x.id, kind: 'BEAM', referenceId: x.payload.referenceId || null, chargeId: x.payload.chargeId || null }));
    }

    app.get('/relay/v1/wait', handle(async (req) => {
        const br = await branchAuth(db, req);
        if (!br.branch_id) throw new ApiError(409, 'สาขายังจับคู่ไม่สมบูรณ์');
        const first = await beamEvents(br);
        if (first.length) return { jobs: first };
        // timeout เป็นวินาที (0 = ไม่รอ) · ไม่ระบุ = 25 วิ
        const sec = parseInt(req.query.timeout, 10);
        const ms = Number.isFinite(sec) ? Math.min(WAIT_MAX, Math.max(0, sec * 1000)) : WAIT_MAX;
        const jobs = await hub.wait(br.branch_id, ms);
        return { jobs: jobs.concat(await beamEvents(br)) };
    }));

    app.post('/relay/v1/answer/:id', { bodyLimit: 2 * 1024 * 1024 }, handle(async (req) => {
        const br = await branchAuth(db, req);
        const b = req.body || {};
        const status = Number(b.status) >= 100 && Number(b.status) < 600 ? Number(b.status) : 502;
        if (!hub.answer(br.branch_id, req.params.id, { status, body: b.body === undefined ? null : b.body })) {
            return { ok: false, late: true };             // มือถือเลิกรอไปแล้ว
        }
    }));

    app.post('/relay/v1/ack', handle(async (req) => {
        const br = await branchAuth(db, req);
        const ids = ((req.body || {}).ids || []).map((x) => String(x).replace(/^b/, '')).filter((x) => /^\d+$/.test(x));
        if (ids.length) {
            await db.query('UPDATE relay_event SET delivered_at = now() WHERE branch_id = $1 AND id = ANY($2::bigint[])', [br.branch_id, ids]);
        }
    }));

    /* ── Beam → HQ ── */
    app.post('/webhooks/beam', handle(async (req, reply) => {
        const key = process.env.RF_BEAM_WEBHOOK_KEY;
        if (!key) throw new ApiError(503, 'ยังไม่ได้ตั้งค่า RF_BEAM_WEBHOOK_KEY');
        if (!verifyWebhook(req.rawBody, req.headers['x-beam-signature'], key)) throw new ApiError(401, 'ลายเซ็นไม่ถูกต้อง');
        const b = req.body || {};
        const d = b.data && typeof b.data === 'object' ? b.data : b;
        const referenceId = String(d.referenceId || '').slice(0, 80) || null;
        const chargeId = String(d.chargeId || d.id || '').slice(0, 80) || null;
        if (!referenceId && !chargeId) { reply.code(202); return { ok: true, ignored: true }; }
        const m = (await db.query(
            `SELECT branch_id FROM mirror WHERE entity = 'payment_charge'
               AND (entity_id = $1 OR payload ->> 'provider_ref' = $2) LIMIT 1`, [referenceId, chargeId])).rows[0];
        await db.query('INSERT INTO relay_event (branch_id, kind, payload) VALUES ($1, $2, $3)',
            [m ? m.branch_id : null, 'BEAM', { referenceId, chargeId, event: String(req.headers['x-beam-event'] || '').slice(0, 60) }]);
        if (m) hub.wake(m.branch_id);
        return { ok: true };
    }));

    /* ── มือถือลูกค้า → HQ → สาขา ── */
    const phone = handle(async (req, reply) => {
        rateLimit('phone:' + req.ip, 120);
        const path = '/api/t/' + req.params['*'];
        if (!allowed(req.method, path)) throw new ApiError(404, 'ไม่พบหน้า');
        const br = (await db.query('SELECT * FROM hq_branch WHERE code = $1 AND active AND token_hash IS NOT NULL',
            [String(req.params.code || '').toUpperCase()])).rows[0];
        if (!br || !br.branch_id) throw new ApiError(404, 'ไม่พบสาขานี้');
        if (!hub.listening(br.branch_id)) {
            throw new ApiError(503, 'ติดต่อร้านไม่ได้ชั่วคราว — ลองใหม่อีกครั้ง หรือต่อ Wi-Fi ของร้าน');
        }
        const body = req.method === 'POST' ? (req.body || {}) : undefined;
        if (body !== undefined && JSON.stringify(body).length > 64 * 1024) throw new ApiError(413, 'ข้อมูลใหญ่เกินไป');
        const res = await hub.request(br.branch_id, { method: req.method, path, body, ip: req.ip });
        reply.code(res.status);
        return res.body === null ? {} : res.body;
    });
    app.get('/r/:code/api/t/*', phone);
    app.post('/r/:code/api/t/*', phone);
}

module.exports = { registerRelay, createHub, allowed };
