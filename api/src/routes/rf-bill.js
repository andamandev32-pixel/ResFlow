/**
 * ResFlow — ย้ายโต๊ะ และส่วนลดท้ายบิล
 * ══════════════════════════════════════════════════════════════════
 * ย้ายโต๊ะ: ย้ายการเข้าร้าน (table_session) ไปโต๊ะว่าง · บิล รอบ และใบ QR เดิมตามไปทั้งหมด
 * ส่วนลด: ท้ายบิลเท่านั้น · เก็บเป็นจำนวนบาท (เปอร์เซ็นต์คิดตอนกด) · total = subtotal − discount
 *         แคชเชียร์ให้เองได้ไม่เกิน cashierDiscountLimit · เกินกว่านั้นผู้จัดการต้องกด
 * ──────────────────────────────────────────────────────────────────
 */
'use strict';

const path = require('path');
const { publish } = require('./stream');
const { audit, touch, ApiError, settingsOf } = require('./orders');

const SHARED = path.join(__dirname, '..', '..', '..', 'shared');
const { CFPerms, CF_PERMS } = require(path.join(SHARED, 'cf-perms.js'));

// แก้ยอดได้เฉพาะตอนยังไม่มีอะไรกำลังเก็บเงินอยู่ — ระหว่างรอโอน/รอตรวจสลิปยอดต้องนิ่ง
const DISCOUNTABLE = ['OPEN_TAB', 'BILL_REQUESTED', 'ORDER_CONFIRMED', 'WAITING_CASH',
                      'PAYMENT_TIMEOUT', 'PAYMENT_FAILED'];

const round2 = (n) => Math.round(n * 100) / 100;

async function lockOrder(c, branchId, orderId) {
    const o = (await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');
    return o;
}

async function moveTable(c, branchId, fromId, toId, ctx) {
    if (!toId) throw new ApiError(400, 'ต้องเลือกโต๊ะปลายทาง');
    if (toId === fromId) throw new ApiError(400, 'โต๊ะปลายทางต้องไม่ใช่โต๊ะเดิม');
    // ล็อกสองโต๊ะตามลำดับ id — สองเครื่องย้ายสวนกันจะไม่ค้าง
    const tables = (await c.query(
        'SELECT id, label, active FROM dining_table WHERE branch_id = $1 AND id = ANY($2) ORDER BY id FOR UPDATE',
        [branchId, [fromId, toId]])).rows;
    const from = tables.find((t) => t.id === fromId);
    const to = tables.find((t) => t.id === toId);
    if (!from || !to) throw new ApiError(404, 'ไม่พบโต๊ะ');
    if (!to.active) throw new ApiError(409, `โต๊ะ ${to.label} ปิดใช้งานอยู่`);

    const session = (await c.query(
        `SELECT id, order_id FROM table_session WHERE table_id = $1 AND status <> 'CLOSED' FOR UPDATE`,
        [fromId])).rows[0];
    if (!session) throw new ApiError(409, `โต๊ะ ${from.label} ไม่มีบิลเปิดอยู่`);
    const busy = (await c.query(
        `SELECT 1 FROM table_session WHERE table_id = $1 AND status <> 'CLOSED'`, [toId])).rows.length;
    if (busy) throw new ApiError(409, `โต๊ะ ${to.label} ไม่ว่าง`);

    await c.query('UPDATE table_session SET table_id = $2 WHERE id = $1', [session.id, toId]);
    await c.query(
        `UPDATE cf_order SET table_label = $2, rev = nextval('global_rev') WHERE id = $1`,
        [session.order_id, to.label]);
    await audit(c, branchId, {
        eventType: 'TABLE_MOVE', orderId: session.order_id, actorKind: ctx.actorKind,
        actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
        reason: `ย้ายโต๊ะ ${from.label} → ${to.label}`, payload: { from: fromId, to: toId },
    });
    await touch(c, branchId, 'orders', session.order_id, 'update');
    await touch(c, branchId, 'tables', fromId, 'update');
    await touch(c, branchId, 'tables', toId, 'update');
    return { orderId: session.order_id, tableId: toId, tableLabel: to.label };
}

/** input: { type: 'AMOUNT' | 'PERCENT', value, reason } · value 0 = เอาส่วนลดออก */
async function setDiscount(c, branchId, orderId, input, ctx) {
    const type = input.type === 'PERCENT' ? 'PERCENT' : 'AMOUNT';
    const value = Number(input.value);
    if (!Number.isFinite(value) || value < 0) throw new ApiError(400, 'ส่วนลดต้องเป็นตัวเลขไม่ติดลบ');
    if (type === 'PERCENT' && value > 100) throw new ApiError(400, 'ส่วนลดเกิน 100% ไม่ได้');
    const reason = String(input.reason || '').trim().slice(0, 200);
    if (value > 0 && !reason) throw new ApiError(400, 'ต้องระบุเหตุผลของส่วนลด');

    const o = await lockOrder(c, branchId, orderId);
    if (o.status === 'WAITING_PAYMENT' || o.status === 'PAYMENT_REVIEW') {
        throw new ApiError(409, 'บิลนี้กำลังรอชำระ — ยกเลิกการชำระก่อน แล้วค่อยให้ส่วนลด');
    }
    if (!DISCOUNTABLE.includes(o.status)) throw new ApiError(409, 'บิลนี้ให้ส่วนลดไม่ได้แล้ว');
    const charging = (await c.query(
        `SELECT 1 FROM payment_charge WHERE order_id = $1 AND status = 'PENDING'`, [orderId])).rows.length;
    if (charging) throw new ApiError(409, 'มีรายการเก็บเงินค้างอยู่ — ยกเลิกรายการนั้นก่อน');

    const subtotal = Number(o.subtotal);
    const discount = round2(type === 'PERCENT' ? subtotal * value / 100 : value);
    // ยอด 0 บาทไม่มีทางรับเงินหรือปิดบิลได้ — ไม่คิดเงินทั้งบิลให้ใช้ "ยกเลิกบิล"
    if (discount > 0 && discount >= subtotal) {
        throw new ApiError(400, 'ส่วนลดต้องน้อยกว่ายอดรวม — ถ้าไม่คิดเงินทั้งบิลให้ยกเลิกบิล');
    }

    if (ctx.user.role !== 'ADMIN' && ctx.user.role !== 'MANAGER') {
        const settings = await settingsOf(c, branchId);
        const limit = Number(settings.cashierDiscountLimit) || 0;
        if (discount > limit) {
            throw new ApiError(403, limit > 0
                ? `ส่วนลดเกิน ${limit} บาท — ให้ผู้จัดการเข้าสู่ระบบแล้วกดให้`
                : 'บัญชีนี้ให้ส่วนลดเองไม่ได้ — ให้ผู้จัดการเข้าสู่ระบบแล้วกดให้');
        }
    }

    const total = round2(subtotal - discount);
    await c.query(
        `UPDATE cf_order SET discount = $2, total = $3, rev = nextval('global_rev') WHERE id = $1`,
        [orderId, discount, total]);
    // QR ใบเก่าถือยอดเดิม — ปล่อยไว้ลูกค้าจะโอนผิดยอด
    await c.query('UPDATE payment_qr SET cancelled_at = now() WHERE order_id = $1 AND cancelled_at IS NULL', [orderId]);
    await audit(c, branchId, {
        eventType: 'DISCOUNT', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: reason || 'เอาส่วนลดออก',
        payload: { type, value, before: Number(o.discount), discount, total },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, discount, total };
}

/** ยกเลิกรายการเดียวที่ยังไม่เสิร์ฟ — เฉพาะบิลเปิดโต๊ะที่ยังไม่เริ่มเก็บเงิน · ต้องมีเหตุผล · ครัวทำเสร็จแล้วผู้จัดการเท่านั้น */
const VOIDABLE = ['OPEN_TAB', 'BILL_REQUESTED'];

async function voidItem(c, branchId, orderId, itemId, input, ctx) {
    const reason = String((input || {}).reason || '').trim().slice(0, 120);
    if (!reason) throw new ApiError(400, 'ต้องระบุเหตุผลที่ยกเลิกรายการ');

    const o = await lockOrder(c, branchId, orderId);
    if (o.service_mode !== 'OPEN_TABLE') throw new ApiError(409, 'ยกเลิกรายการได้เฉพาะบิลเปิดโต๊ะ');
    if (!VOIDABLE.includes(o.status)) {
        throw new ApiError(409, 'บิลนี้เริ่มเก็บเงินแล้ว — ยกเลิกรายการไม่ได้ (ถ้าจะแก้ให้ยกเลิกการเก็บเงินก่อน)');
    }
    const charging = (await c.query(
        `SELECT 1 FROM payment_charge WHERE order_id = $1 AND status = 'PENDING'`, [orderId])).rows.length;
    if (charging) throw new ApiError(409, 'มีรายการเก็บเงินค้างอยู่ — ยกเลิกรายการนั้นก่อน');

    const it = (await c.query(
        'SELECT * FROM order_item WHERE id = $1 AND order_id = $2 FOR UPDATE', [itemId, orderId])).rows[0];
    if (!it) throw new ApiError(404, 'ไม่พบรายการ');
    if (it.item_status === 'VOID') return { orderId, itemId, already: true, subtotal: Number(o.subtotal), total: Number(o.total) };

    const rd = (await c.query(
        'SELECT status FROM order_round WHERE order_id = $1 AND round_no = $2 FOR UPDATE',
        [orderId, it.round_no])).rows[0];
    if (rd && rd.status === 'PENDING') throw new ApiError(409, 'รอบนี้ยังรอรับ — ให้ปฏิเสธทั้งรอบแทน');

    const st = (await c.query(
        'SELECT status FROM order_station_status WHERE order_id = $1 AND round_no = $2 AND station = $3',
        [orderId, it.round_no, it.station])).rows[0];
    const done = it.item_status === 'READY' || (st && st.status === 'READY');
    if (done && (CF_PERMS[ctx.user.role] || {}).PAY_OVERRIDE !== true) {
        throw new ApiError(403, 'ครัวทำรายการนี้เสร็จแล้ว — ให้ผู้จัดการเข้าสู่ระบบแล้วกดยกเลิก');
    }

    // พนักงานเสิร์ฟ (ไม่มีสิทธิ์รับเงิน) ยกเลิกได้เฉพาะรายการที่ครัวยังไม่เริ่มทำ
    if (!CFPerms.can(ctx.user.role, 'PAY_RECEIVE') && !(st && st.status === 'QUEUED')) {
        throw new ApiError(403, 'ครัวเริ่มทำรายการนี้แล้ว — ให้แคชเชียร์หรือผู้จัดการยกเลิก');
    }
    await c.query("UPDATE order_item SET item_status = 'VOID' WHERE id = $1", [itemId]);

    // คืนสต็อกของสินค้าที่นับจำนวน
    const pr = (await c.query(
        'SELECT stock_qty FROM product WHERE id = $1 AND branch_id = $2 AND stock_qty IS NOT NULL FOR UPDATE',
        [it.product_id, branchId])).rows[0];
    if (pr) {
        await c.query(
            `UPDATE product SET sold_out = CASE WHEN stock_qty = 0 THEN false ELSE sold_out END,
                    stock_qty = stock_qty + $2, updated_at = now() WHERE id = $1`, [it.product_id, it.qty]);
        await touch(c, branchId, 'products', it.product_id, 'update');
    }

    const line = round2(Number(it.unit_price) * it.qty);
    const left = (await c.query(
        `SELECT count(*)::int AS n,
                count(*) FILTER (WHERE station = $3)::int AS st
           FROM order_item WHERE order_id = $1 AND round_no = $2 AND item_status <> 'VOID'`,
        [orderId, it.round_no, it.station])).rows[0];
    await c.query(
        `UPDATE order_round SET subtotal = GREATEST(0, subtotal - $3),
                status = CASE WHEN $4 = 0 THEN 'REJECTED' ELSE status END,
                reject_reason = CASE WHEN $4 = 0 THEN $5 ELSE reject_reason END
          WHERE order_id = $1 AND round_no = $2`,
        [orderId, it.round_no, line, left.n, 'ยกเลิกรายการ: ' + reason]);
    // สถานีที่ไม่เหลืองานในรอบนี้ — เอาตั๋วออกจากจอครัว
    if (left.st === 0) {
        await c.query('DELETE FROM order_station_status WHERE order_id = $1 AND round_no = $2 AND station = $3',
            [orderId, it.round_no, it.station]);
    }

    const subtotal = Math.max(0, round2(Number(o.subtotal) - line));
    // ส่วนลดที่ให้ไว้ตอนยอดสูงกว่านี้ห้ามกลายเป็นบิล 0 บาทเงียบ ๆ (กติกาเดียวกับ setDiscount)
    if (Number(o.discount) > 0 && subtotal > 0 && Number(o.discount) >= subtotal) {
        throw new ApiError(409, 'ส่วนลดจะเท่ากับหรือเกินยอดที่เหลือ — เอาส่วนลดออกก่อน แล้วค่อยยกเลิกรายการ');
    }
    const discount = Math.min(Number(o.discount), subtotal);
    const total = round2(subtotal - discount);
    await c.query(
        `UPDATE cf_order SET subtotal = $2, discount = $3, total = $4, rev = nextval('global_rev') WHERE id = $1`,
        [orderId, subtotal, discount, total]);
    // QR ใบเก่าถือยอดเดิม
    await c.query('UPDATE payment_qr SET cancelled_at = now() WHERE order_id = $1 AND cancelled_at IS NULL', [orderId]);
    await audit(c, branchId, {
        eventType: 'ITEM_VOIDED', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason,
        payload: { itemId, name: it.name_snapshot, qty: it.qty, line, kitchenDone: !!done, subtotal, total },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, itemId, line, subtotal, discount, total };
}

function registerBill(app, deps) {
    const { tx, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;

    app.post('/api/tables/:id/move', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');   // เสิร์ฟย้ายโต๊ะได้ (บทบาทที่รับเงินได้ล้วนมี ORDER_TAKE)
        const out = await tx((c) => moveTable(c, branchId(), req.params.id, (req.body || {}).toTableId, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        publish(branchId(), { entity: 'tables', op: 'update', id: out.tableId });
        return out;
    }));

    app.post('/api/orders/:id/discount', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        const out = await tx((c) => setDiscount(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));

    app.post('/api/orders/:id/items/:itemId/void', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_VOID');
        const out = await tx((c) => voidItem(c, branchId(), req.params.id, req.params.itemId, req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));
}

module.exports = { registerBill, moveTable, setDiscount, voidItem };
