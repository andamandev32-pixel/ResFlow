/**
 * ResFlow HQ — รับข้อมูลจากสาขา
 *   POST /ingest/v1   Authorization: Bearer <token ของสาขา>   Idempotency-Key: <สาขา>:<id แรก>-<id สุดท้าย>
 *   body { rows: [{ id, branch_id, entity, entity_id, op, payload, row_rev }], pending }
 *
 * กติกา
 *   - ชุดเดิม (key เดิม) ซ้ำ → ตอบสำเร็จโดยไม่ทำอะไร (สาขาส่งใหม่เพราะคำตอบหาย)
 *   - แถวของสาขาอื่นในชุด → ปฏิเสธทั้งชุด (token สาขาหนึ่งเขียนข้อมูลอีกสาขาไม่ได้)
 *   - upsert ตาม (สาขา, ตาราง, id) เฉพาะ row_rev ที่ใหม่กว่า → ลำดับมาสลับได้ ผลเหมือนเดิม
 *   - ลบคอลัมน์ลับทิ้งอีกชั้น แม้ trigger ฝั่งสาขาตัดมาแล้ว (กันพลาดตอนเพิ่มตารางใหม่)
 */
'use strict';
const { ApiError, handle, branchAuth } = require('../lib');

const MAX_ROWS = 1000;
const SECRET_KEYS = ['password_hash', 'pin_hash', 'pairing_token_hash', 'pair_code_hash', 'qr_token',
    'bolt_connection_id', 'idempotency_key', 'token_hash', 'hq_token', 'ocr_raw'];
const ENTITY = /^[a-z_]{2,40}$/;

function registerIngest(app, ctx) {
    const { db, onIngest } = ctx;
    app.post('/ingest/v1', { bodyLimit: 16 * 1024 * 1024 }, handle(async (req) => {
        const br = await branchAuth(db, req);
        if (!br.branch_id) throw new ApiError(409, 'สาขายังจับคู่ไม่สมบูรณ์');
        const key = String(req.headers['idempotency-key'] || '');
        if (!key || key.length > 120) throw new ApiError(400, 'ต้องส่ง Idempotency-Key');
        const b = req.body || {};
        const rows = Array.isArray(b.rows) ? b.rows : null;
        if (!rows || rows.length > MAX_ROWS) throw new ApiError(400, `rows ต้องเป็นรายการไม่เกิน ${MAX_ROWS} แถว`);

        // ตรวจทั้งชุดก่อนเขียน — ชุดที่มีแถวผิดต้องไม่ลงครึ่งเดียว
        const latest = new Map();
        for (const r of rows) {
            if (!r || !ENTITY.test(r.entity) || typeof r.entity_id !== 'string' || !r.entity_id
                || !['insert', 'update', 'delete'].includes(r.op) || !Number.isFinite(Number(r.row_rev))
                || typeof r.payload !== 'object' || r.payload === null) {
                throw new ApiError(400, 'แถวในชุดไม่ถูกรูปแบบ');
            }
            if (r.branch_id !== br.branch_id) throw new ApiError(403, 'ชุดข้อมูลมีแถวของสาขาอื่น');
            // ในชุดเดียวกันอาจมีแถวเดียวกันหลายรุ่น — เก็บรุ่นล่าสุด (ON CONFLICT แตะแถวเดิมสองครั้งไม่ได้)
            const k = r.entity + '\u0000' + r.entity_id;
            const prev = latest.get(k);
            if (!prev || Number(prev.row_rev) < Number(r.row_rev)) latest.set(k, r);
        }

        const out = await db.tx(async (c) => {
            const ins = await c.query(
                `INSERT INTO ingest_batch (branch_id, idempotency_key, rows) VALUES ($1, $2, $3)
                 ON CONFLICT DO NOTHING RETURNING 1`, [br.branch_id, key, rows.length]);
            if (!ins.rows.length) return { ok: true, duplicate: true, accepted: 0 };

            const list = [...latest.values()].map((r) => {
                const p = Object.assign({}, r.payload);
                SECRET_KEYS.forEach((s) => { delete p[s]; });
                return { e: r.entity, i: r.entity_id, v: Number(r.row_rev), o: r.op, p };
            });
            let accepted = 0;
            if (list.length) {
                const res = await c.query(
                    `INSERT INTO mirror (branch_id, entity, entity_id, row_rev, op, deleted, payload)
                     SELECT $1, x.e, x.i, x.v, x.o, x.o = 'delete', x.p
                       FROM jsonb_to_recordset($2::jsonb) AS x(e text, i text, v bigint, o text, p jsonb)
                     ON CONFLICT (branch_id, entity, entity_id) DO UPDATE
                        SET row_rev = EXCLUDED.row_rev, op = EXCLUDED.op, deleted = EXCLUDED.deleted,
                            -- แถวที่ถูกลบเก็บข้อมูลล่าสุดไว้ (payload ของ delete มีแค่กุญแจ)
                            payload = CASE WHEN EXCLUDED.deleted THEN mirror.payload ELSE EXCLUDED.payload END,
                            received_at = now()
                      WHERE mirror.row_rev < EXCLUDED.row_rev`,
                    [br.branch_id, JSON.stringify(list)]);
                accepted = res.rowCount;
            }
            await c.query(
                'UPDATE hq_branch SET last_push_at = now(), outbox_pending = $2 WHERE id = $1',
                [br.id, Number.isFinite(Number(b.pending)) ? Number(b.pending) : null]);
            return { ok: true, accepted, received: rows.length };
        });
        if (onIngest && !out.duplicate) onIngest(br);
        // สาขาแก้ค่าตั้ง/ข้อมูลร้าน → หน้าค่าตั้งกลางที่เปิดอยู่ดึงใหม่
        if (out.accepted && ctx.notify && rows.some((r) => r.entity === 'app_setting' || r.entity === 'branch')) ctx.notify();
        return out;
    }));
}

module.exports = { registerIngest, SECRET_KEYS };
