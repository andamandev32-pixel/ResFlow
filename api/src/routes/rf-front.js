/**
 * ResFlow — งานหน้าร้าน (ยกมาจาก cafeflow migration 014 + 016 แล้วปรับให้เข้ากับ ResFlow)
 * ══════════════════════════════════════════════════════════════════
 *   POST /api/orders/:id/call-staff      ลูกค้าที่คีออสก์เรียกพนักงาน → แคชเชียร์ขึ้นแถบเตือนค้าง
 *   POST /api/orders/:id/help-ack        แคชเชียร์รับทราบ
 *   POST /api/orders/:id/kiosk-cancel    ลูกค้ากลับไปแก้รายการ (ยกเลิกบิลจ่ายก่อนที่ยังไม่จ่าย)
 *   POST /api/orders/:id/recall          เรียกคิวซ้ำที่จอแสดงคิว
 *   POST /api/orders/:id/queue-ticket    พิมพ์บัตรคิวซ้ำ (สำเนา) ที่เครื่องของเคาน์เตอร์
 *   POST /api/orders/:id/kitchen-slip    พิมพ์สลิปครัวซ้ำ (สถานี + รอบ)
 *
 * ต่างจาก cafeflow:
 *   · kiosk-cancel เฉพาะบิลจ่ายก่อน (PAY_FIRST) — บิลเปิดโต๊ะไม่มีคีออสก์จ่ายก่อน
 *     และต้องดู "charge" ของ Beam ด้วย: จ่ายสำเร็จแล้ว = ปฏิเสธ · ยังค้าง = ถาม Beam ก่อนแล้วค่อยยกเลิก
 *   · สลิปครัวเป็นรายรอบ (บิลเปิดโต๊ะไม่ระบุรอบ = รอบล่าสุด)
 *   · งานพิมพ์ผ่าน enqueue() เดิม — ไม่ตั้งเครื่องพิมพ์เอง
 */
'use strict';
const path = require('path');
const { ROOT } = require('../env');
const { CFPerms } = require(path.join(ROOT, 'shared', 'cf-perms.js'));
const { CF_STATIONS } = require(path.join(ROOT, 'shared', 'cf-consts.js'));
const O = require('./orders');
const { publish } = require('./stream');

const { ApiError, audit, touch, transition, itemsForStation, settingsOf } = O;

const RECALL_DEBOUNCE_MS = 8000;
const PAID_STATUSES = ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'];

function registerFront(app, deps) {
    const { tx, pool, query, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;
    const pdeps = { tx, pool };

    const isKiosk = (ctx) => !ctx.user && ctx.device && ctx.device.kind === 'KIOSK';
    const emit = (id) => publish(branchId(), { entity: 'orders', op: 'update', id });
    const lockOrder = async (c, id) => {
        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
            [id, branchId()])).rows[0];
        if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
        return o;
    };
    const getOrder = async (c, id) => {
        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2',
            [id, branchId()])).rows[0];
        if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
        return o;
    };
    const printerInfo = (p) => (p ? { id: p.id, name: p.name_th } : null);

    /* ── ลูกค้าเรียกพนักงาน ───────────────────────────── */
    app.post('/api/orders/:id/call-staff', handle(async (req) => {
        const ctx = await context(req);
        if (!isKiosk(ctx)) throw new ApiError(403, 'ใช้ได้เฉพาะคีออสก์');
        const reason = String((req.body || {}).reason || '').trim().slice(0, 300) || 'ลูกค้ากดแจ้งพนักงาน';
        await tx(async (c) => {
            const o = await lockOrder(c, req.params.id);
            if (o.kiosk_id !== ctx.device.id) throw new ApiError(403, 'ออเดอร์นี้ไม่ได้สั่งจากเครื่องนี้');
            await c.query(
                `UPDATE cf_order SET help_at = now(), help_reason = $2, help_ack_at = NULL, help_ack_by = NULL,
                        rev = nextval('global_rev') WHERE id = $1`, [o.id, reason]);
            await audit(c, branchId(), {
                eventType: 'CALL_STAFF', orderId: o.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, reason,
            });
            await touch(c, branchId(), 'orders', o.id, 'update');
        });
        emit(req.params.id);
        return { ok: true };
    }));

    app.post('/api/orders/:id/help-ack', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        await tx(async (c) => {
            const r = await c.query(
                `UPDATE cf_order SET help_ack_at = now(), help_ack_by = $3, rev = nextval('global_rev')
                  WHERE id = $1 AND branch_id = $2 AND help_at IS NOT NULL AND help_ack_at IS NULL
                  RETURNING id`, [req.params.id, branchId(), ctx.actorUserId || null]);
            if (!r.rows.length) return;
            await audit(c, branchId(), {
                eventType: 'CALL_STAFF_ACK', orderId: req.params.id, actorKind: ctx.actorKind,
                actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
            });
            await touch(c, branchId(), 'orders', req.params.id, 'update');
        });
        emit(req.params.id);
        return { ok: true };
    }));

    /* ── ลูกค้ากลับไปแก้รายการ ───────────────────────── */
    /**
     * ช่องแคบโดยตั้งใจ — คีออสก์ยกเลิกบิลทั่วไปไม่ได้:
     *   · บิลของคีออสก์เครื่องนี้ · จ่ายก่อน (PAY_FIRST) · ยังรอจ่าย QR (WAITING_PAYMENT) หรือ QR หมดเวลา
     *   · ไม่มีสลิปสแกนเข้ามาเลย · ไม่มี charge ของ Beam ที่จ่ายสำเร็จ
     *   · charge ที่ยังค้าง: ถาม Beam ก่อน (จ่ายแล้ว = บิลกลายเป็น PAID → ปฏิเสธ) แล้วยกเลิก charge ก่อนยกเลิกบิล
     * รอเงินสด (WAITING_CASH) ไม่รวม — ลูกค้าอาจกำลังยื่นเงินที่เคาน์เตอร์
     */
    app.post('/api/orders/:id/kiosk-cancel', handle(async (req) => {
        const ctx = await context(req);
        if (!isKiosk(ctx)) throw new ApiError(403, 'ใช้ได้เฉพาะคีออสก์');
        const id = req.params.id;
        const P = require('../payments');
        const OK = ['WAITING_PAYMENT', 'PAYMENT_TIMEOUT'];
        const check = async (c) => {
            const o = await getOrder(c, id);
            if (o.kiosk_id !== ctx.device.id) throw new ApiError(403, 'ออเดอร์นี้ไม่ได้สั่งจากเครื่องนี้');
            if (o.service_mode !== 'PAY_FIRST') throw new ApiError(409, 'ออเดอร์นี้แก้ไม่ได้ กรุณาแจ้งพนักงาน');
            if (!OK.includes(o.status)) throw new ApiError(409, 'ออเดอร์นี้แก้ไม่ได้แล้ว กรุณาแจ้งพนักงาน', { from: o.status });
            if ((await c.query('SELECT 1 FROM payment_slip WHERE order_id = $1 LIMIT 1', [id])).rows.length) {
                throw new ApiError(409, 'มีสลิปสแกนเข้ามาแล้ว กรุณาแจ้งพนักงาน');
            }
            const ch = (await c.query(
                "SELECT id, status FROM payment_charge WHERE order_id = $1 AND status IN ('PENDING','SUCCEEDED')", [id])).rows;
            if (ch.some((x) => x.status === 'SUCCEEDED')) throw new ApiError(409, 'ชำระเงินแล้ว กรุณาแจ้งพนักงาน');
            return { o, pending: ch.filter((x) => x.status === 'PENDING') };
        };

        // นอกทรานแซกชัน: ถาม Beam แล้วยกเลิก charge ที่ค้าง (เรียก Beam ในทรานแซกชันไม่ได้ — กติกา P3)
        const first = await check({ query });
        for (const ch of first.pending) {
            const st = await P.pollCharge(branchId(), ch.id, pdeps);
            if (st === 'SUCCEEDED') throw new ApiError(409, 'ชำระเงินแล้ว กรุณาแจ้งพนักงาน');
            await P.cancelCharge(branchId(), ch.id, pdeps);
        }

        const out = await tx(async (c) => {
            await lockOrder(c, id);
            const { o } = await check(c);
            return transition(c, branchId(), o.id, 'CANCELLED',
                { reason: 'ลูกค้ากลับไปแก้รายการที่คีออสก์ (ยังไม่ได้ชำระ)' }, ctx);
        });
        emit(id);
        return out;
    }));

    /* ── เรียกคิวซ้ำ ──────────────────────────────────── */
    app.post('/api/orders/:id/recall', handle(async (req) => {
        const ctx = await context(req);
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        if (!CFPerms.can(ctx.user.role, 'PAY_RECEIVE') && !CFPerms.can(ctx.user.role, 'KITCHEN')) {
            throw new ApiError(403, 'บัญชีนี้เรียกคิวไม่ได้');
        }
        const out = await tx(async (c) => {
            const o = await lockOrder(c, req.params.id);
            if (o.status !== 'READY') throw new ApiError(409, 'เรียกซ้ำได้เฉพาะออเดอร์ที่พร้อมรับ');
            // กดรัวภายใน 8 วินาที = นับครั้งเดียว
            if (o.recall_at && Date.now() - new Date(o.recall_at).getTime() < RECALL_DEBOUNCE_MS) {
                return { ok: true, recallCount: o.recall_count, duplicate: true };
            }
            const r = (await c.query(
                `UPDATE cf_order SET recall_at = now(), recall_count = recall_count + 1,
                        rev = nextval('global_rev') WHERE id = $1 RETURNING recall_count`, [o.id])).rows[0];
            await audit(c, branchId(), {
                eventType: 'ORDER_RECALL', orderId: o.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, reason: 'เรียกคิวซ้ำครั้งที่ ' + r.recall_count,
            });
            await touch(c, branchId(), 'orders', o.id, 'update');
            return { ok: true, recallCount: r.recall_count };
        });
        emit(req.params.id);
        return out;
    }));

    /* ── พิมพ์บัตรคิวซ้ำ ──────────────────────────────── */
    app.post('/api/orders/:id/queue-ticket', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        return tx(async (c) => {
            const o = await getOrder(c, req.params.id);
            if (o.service_mode !== 'PAY_FIRST') throw new ApiError(409, 'บัตรคิวใช้กับบิลจ่ายก่อนเท่านั้น');
            const kind = PAID_STATUSES.includes(o.status) ? 'PAID'
                : o.status === 'WAITING_CASH' ? 'CASH'
                : o.status === 'PAYMENT_REVIEW' ? 'REVIEW'
                : ['WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'].includes(o.status) ? 'TIMEOUT' : null;
            if (!kind) throw new ApiError(409, 'ออเดอร์นี้ไม่มีบัตรคิวให้พิมพ์');

            const { printerFor, enqueue, ticketPayment } = require('../print/worker');
            const { kioskTicket, loadLogo } = require('../print/raster');
            const escpos = require('../print/escpos');
            const printer = await printerFor(c, branchId(), null);
            if (!printer) throw new ApiError(409, 'ยังไม่ได้ตั้งเครื่องพิมพ์ของเคาน์เตอร์');
            const branch = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId()])).rows[0];
            const width = printer.paper_width || '80mm';
            const settings = await settingsOf(c, branchId());
            const doc = kioskTicket({
                order: o, items: await itemsForStation(c, o.id, null), branch, kind, width,
                dots: printer.print_dots || undefined, settings, copy: true, payment: await ticketPayment(c, o.id), logo: await loadLogo(settings.brandLogo),
            });
            const jobId = await enqueue(c, branchId(), {
                orderId: o.id, deviceId: printer.id, docType: 'PAYMENT_TICKET', paperWidth: width,
                payload: escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height }),
            });
            await audit(c, branchId(), {
                eventType: 'PRINT', orderId: o.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, payload: { docType: 'QUEUE_TICKET_COPY', jobId },
            });
            return { ok: true, jobId, printer: printerInfo(printer) };
        });
    }));

    /* ── พิมพ์สลิปครัวซ้ำ ─────────────────────────────── */
    app.post('/api/orders/:id/kitchen-slip', handle(async (req) => {
        const ctx = await context(req);
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        if (!CFPerms.can(ctx.user.role, 'PAY_RECEIVE') && !CFPerms.can(ctx.user.role, 'KITCHEN')) {
            throw new ApiError(403, 'บัญชีนี้พิมพ์สลิปครัวไม่ได้');
        }
        const station = String((req.body || {}).station || '');
        if (!CF_STATIONS[station]) throw new ApiError(400, 'ไม่รู้จักสถานี');

        const out = await tx(async (c) => {
            const o = await getOrder(c, req.params.id);
            let roundNo = (req.body || {}).roundNo != null ? parseInt(req.body.roundNo, 10) : null;
            if (roundNo == null && o.service_mode === 'OPEN_TABLE') {
                // ไม่ระบุรอบ = รอบล่าสุดที่สถานีนี้มีรายการ
                roundNo = (await c.query(
                    'SELECT max(round_no) AS r FROM order_item WHERE order_id = $1 AND station = $2',
                    [o.id, station])).rows[0].r;
            }
            const items = await itemsForStation(c, o.id, station, roundNo);
            if (!items.length) throw new ApiError(404, 'สถานีนี้ไม่มีรายการในออเดอร์');

            const { printerFor, enqueue, slipShop } = require('../print/worker');
            const { kitchenSlip } = require('../print/raster');
            const escpos = require('../print/escpos');
            const printer = await printerFor(c, branchId(), station);
            const width = (printer && printer.paper_width) || '58mm';
            const doc = kitchenSlip({
                order: o, items, station, stationLabel: CF_STATIONS[station].label, width, roundNo,
                dots: printer && printer.print_dots ? printer.print_dots : undefined,
                ...await slipShop(c, branchId(), await settingsOf(c, branchId())),
            });
            const jobId = await enqueue(c, branchId(), {
                orderId: o.id, deviceId: printer ? printer.id : null, docType: 'KITCHEN_SLIP', paperWidth: width,
                payload: escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height }),
            });
            await audit(c, branchId(), {
                eventType: 'PRINT', orderId: o.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, payload: { docType: 'KITCHEN_SLIP', station, roundNo, jobId },
            });
            return { ok: true, jobId, station, roundNo, printer: printerInfo(printer) };
        });
        return out;
    }));
}

module.exports = { registerFront };
