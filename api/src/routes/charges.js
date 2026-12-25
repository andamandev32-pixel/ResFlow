/**
 * ResFlow — API การเก็บเงินผ่าน Beam (P3)
 * ══════════════════════════════════════════════════════════════════
 *   GET  /api/payments/methods                     ช่องทางที่ใช้ได้ตอนนี้ (ตามค่าตั้ง + Beam ติดต่อได้ไหม)
 *   POST /api/orders/:id/charges                   เริ่มเก็บเงิน {channel: QR|TERMINAL, boltDeviceId?}
 *   GET  /api/orders/:id/charges/:chargeId         สถานะ (ถาม Beam ให้ด้วยถ้าไม่ได้ถามมา 2 วินาที)
 *   POST /api/orders/:id/charges/:chargeId/cancel  ลูกค้ายกเลิก / เปลี่ยนวิธีจ่าย
 *   GET  /api/payments/reviews                     เงินเข้าแล้วแต่ปิดบิลเองไม่ได้ (พนักงานรับเงิน)
 *   POST /api/payments/reviews/:id/resolve         ผู้จัดการบันทึกว่าจัดการแล้ว {note}
 *   POST/DELETE /api/devices/:id/bolt-pair         ผูก/เลิกผูกเครื่อง Beam Bolt (ผู้จัดการ)
 *   POST /api/t/:token/pay  ·  GET /api/t/:token/pay/:chargeId   ลูกค้าจ่ายบิลเปิดโต๊ะผ่าน QR ของ Beam บนมือถือ
 */
'use strict';
const P = require('../payments');
const { CF_PERMS } = require('../../../shared/cf-perms.js');
const { ApiError } = require('./orders');
const { publish } = require('./stream');

function registerCharges(app, deps) {
    const { tx, pool, query, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;
    const pdeps = { tx, pool };

    /** คีออสก์ที่จับคู่แล้ว หรือพนักงานที่รับเงินได้ */
    function payer(ctx) {
        if (ctx.user) { requirePerm(ctx, 'PAY_RECEIVE'); return; }
        if (ctx.device && ['KIOSK', 'TABLE'].includes(ctx.device.kind)) return;
        throw new ApiError(401, 'ต้องเข้าสู่ระบบ หรือใช้เครื่องที่จับคู่แล้ว');
    }
    /** คีออสก์แตะได้เฉพาะบิลของเครื่องตัวเอง · แท็บเล็ตโต๊ะเฉพาะบิลของโต๊ะตัวเอง */
    async function ownOrder(ctx, orderId) {
        if (ctx.user || !ctx.device) return;
        const sql = ctx.device.kind === 'TABLE'
            ? `SELECT 1 FROM table_session s JOIN dining_table t ON t.id = s.table_id
                WHERE s.order_id = $1 AND s.status <> 'CLOSED' AND t.device_id = $2 AND t.branch_id = $3`
            : 'SELECT 1 FROM cf_order WHERE id = $1 AND kiosk_id = $2 AND branch_id = $3';
        if (!(await query(sql, [orderId, ctx.device.id, branchId()])).rows.length) {
            throw new ApiError(403, 'ออเดอร์นี้ไม่ได้สั่งจากเครื่องนี้');
        }
    }
    async function chargeOf(orderId, chargeId) {
        const r = (await query('SELECT * FROM payment_charge WHERE id = $1 AND order_id = $2 AND branch_id = $3',
            [chargeId, orderId, branchId()])).rows[0];
        if (!r) throw new ApiError(404, 'ไม่พบรายการเก็บเงินนี้');
        return r;
    }
    /** ถาม Beam ให้ทันทีถ้าไม่ได้ถามมาสักพัก — หน้าจอเห็นผลเร็วขึ้นโดยไม่ต้องรอรอบของ poller */
    async function fresh(r) {
        const stale = !r.last_polled_at || Date.now() - new Date(r.last_polled_at).getTime() > 2000;
        if (r.status === 'PENDING' && r.provider_ref && stale) {
            const st = await P.pollCharge(branchId(), r.id, pdeps);
            if (st !== 'PENDING') publish(branchId(), { entity: 'orders', op: 'update', id: r.order_id });
            return (await query('SELECT * FROM payment_charge WHERE id = $1', [r.id])).rows[0];
        }
        return r;
    }

    app.get('/api/payments/methods', handle(async (req) => {
        const ctx = await context(req);
        payer(ctx);
        const deviceId = ctx.device ? ctx.device.id : (req.query.deviceId || null);
        return P.availableMethods({ query }, branchId(), deviceId);
    }));

    app.post('/api/orders/:id/charges', handle(async (req) => {
        const ctx = await context(req);
        payer(ctx);
        await ownOrder(ctx, req.params.id);
        const b = req.body || {};
        const out = await P.startCharge(branchId(), {
            tx, ctx, orderId: req.params.id, channel: b.channel === 'TERMINAL' ? 'TERMINAL' : 'QR',
            deviceId: ctx.device ? ctx.device.id : (b.deviceId || null),
            boltDeviceId: ctx.device ? null : (b.boltDeviceId || null),
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    app.get('/api/orders/:id/charges/:chargeId', handle(async (req) => {
        const ctx = await context(req);
        payer(ctx);
        await ownOrder(ctx, req.params.id);
        return P.toCharge(await fresh(await chargeOf(req.params.id, req.params.chargeId)));
    }));

    app.post('/api/orders/:id/charges/:chargeId/cancel', handle(async (req) => {
        const ctx = await context(req);
        payer(ctx);
        await ownOrder(ctx, req.params.id);
        await chargeOf(req.params.id, req.params.chargeId);
        const out = await P.cancelCharge(branchId(), req.params.chargeId, pdeps);
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    /* ── เงินเข้าแล้วแต่จับคู่กับบิลไม่ได้ ── */
    app.get('/api/payments/reviews', handle(async (req) => {
        requirePerm(await context(req), 'PAY_RECEIVE');
        return { items: await P.unmatched({ query }, branchId()) };
    }));

    app.post('/api/payments/reviews/:id/resolve', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        if (CF_PERMS[ctx.user.role].PAY_OVERRIDE !== true) {   // 'LIMITED' (แคชเชียร์) ไม่พอ
            throw new ApiError(403, 'ให้ผู้จัดการเป็นคนกดว่าจัดการแล้ว');
        }
        const out = await tx((c) => P.resolveUnmatched(c, branchId(), req.params.id, (req.body || {}).note, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    app.post('/api/devices/:id/bolt-pair', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx(async (c) => {
            const r = await P.pairBolt(c, branchId(), req.params.id, (req.body || {}).pairingCode);
            const { audit } = require('./orders');
            await audit(c, branchId(), { eventType: 'DEVICE_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, reason: 'ผูกเครื่อง Beam Bolt กับ ' + req.params.id });
            return r;
        });
        publish(branchId(), { entity: 'devices', op: 'update', id: req.params.id });
        return out;
    }));

    app.delete('/api/devices/:id/bolt-pair', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => P.unpairBolt(c, branchId(), req.params.id));
        publish(branchId(), { entity: 'devices', op: 'update', id: req.params.id });
        return out;
    }));

    /* ── ลูกค้าจ่ายบิลเปิดโต๊ะจากใบ QR บนมือถือ ── */
    const { visitByToken } = require('./tables');
    const qrCtx = (req, t) => ({ actorKind: 'KIOSK', actorUserId: null, deviceId: 'QR:' + t.id,
        ip: req.ip ? req.ip.replace(/^::ffff:/, '') : null, user: null, device: null });

    app.post('/api/t/:token/pay', handle(async (req) => {
        const { t } = await tx((c) => visitByToken(c, branchId(), req.params.token));
        const o = (await query('SELECT status FROM cf_order WHERE id = $1', [t.order_id])).rows[0];
        if (!['BILL_REQUESTED', 'WAITING_PAYMENT', 'PAYMENT_FAILED'].includes(o.status)) {
            throw new ApiError(409, 'กด "เรียกเก็บเงิน" ก่อน แล้วจึงจ่ายด้วย QR');
        }
        const out = await P.startCharge(branchId(), { tx, ctx: qrCtx(req, t), orderId: t.order_id, channel: 'QR',
            deviceId: 'QR:' + t.id });
        publish(branchId(), { entity: 'orders', op: 'update', id: t.order_id });
        return out;
    }));

    app.get('/api/t/:token/pay/:chargeId', handle(async (req) => {
        // จ่ายสำเร็จแล้วบิลปิด session เป็น CLOSED — จึงค้นด้วย token โดยไม่สนสถานะ
        // แต่ charge ต้องเป็นของบิลที่ผูกกับใบนี้เท่านั้น (ใบอื่นเดา chargeId มาดูไม่ได้)
        const { tokenFrom } = require('./tables');
        const r = (await query(
            `SELECT ch.* FROM payment_charge ch
               JOIN table_session s ON s.order_id = ch.order_id
              WHERE ch.id = $1 AND ch.branch_id = $2 AND s.qr_token = $3`,
            [req.params.chargeId, branchId(), tokenFrom(req.params.token)])).rows[0];
        if (!r) throw new ApiError(404, 'ไม่พบรายการเก็บเงินนี้');
        return P.toCharge(await fresh(r));
    }));
}

module.exports = { registerCharges };
