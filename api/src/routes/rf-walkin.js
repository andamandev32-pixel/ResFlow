/**
 * ResFlow — รับออเดอร์โดยยังไม่มีโต๊ะ (ค่าตั้ง walkInOrder · migration 018)
 * ══════════════════════════════════════════════════════════════════
 * พนักงานถือมือถือรับออเดอร์ก่อนลูกค้าได้โต๊ะ (หรือซื้อกลับบ้าน):
 *   เปิดบิล (กลับบ้าน/ทานที่ร้าน · ชื่อ · ป้ายโต๊ะ ใส่หรือไม่ใส่ก็ได้) → สั่งเป็นรอบเข้าครัวทันที
 *   → ได้โต๊ะแล้วผูกโต๊ะทีหลัง → จ่ายที่แคชเชียร์
 *
 * เป็นบิลเปิดโต๊ะ (service_mode = OPEN_TABLE) ตัวเดิมทุกอย่าง ต่างแค่ยังไม่มี table_session
 *   - สั่งเพิ่ม = addRound() · เรียกเก็บ/รับเงิน/ยกเลิก = transition() ตัวเดิม (ผังสถานะเดิม)
 *   - ผูกโต๊ะ = สร้าง table_session ให้บิลเดิม (ใบ QR ออกตอนนี้ ไม่ใช่ตอนเปิดบิล)
 *   - closeSession / UPDATE table_session ใน transition ไม่เจอแถว = ไม่ทำอะไร จึงไม่ต้องแก้
 */
'use strict';
const crypto = require('crypto');
const { publish } = require('./stream');
const {
    audit, touch, ApiError, settingsOf, nextOrderNo, requireOpenShift, cleanTableLabel,
} = require('./orders');
const { queueVisitSlip, visitUrlFor } = require('./tables');

const UUID_RE = /^[0-9a-f-]{36}$/i;
// บิลที่ยังแก้ชื่อ/ป้ายได้ — ปิดแล้วหรือยกเลิกแล้วไม่ให้แก้ย้อนหลัง
const EDITABLE = ['OPEN_TAB', 'BILL_REQUESTED', 'WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT',
                  'PAYMENT_REVIEW', 'PAYMENT_FAILED'];

function cleanName(v) {
    const t = String(v == null ? '' : v).trim().replace(/\s+/g, ' ');
    if (t.length > 40) throw new ApiError(400, 'ชื่อลูกค้ายาวเกิน 40 ตัวอักษร');
    return t || null;
}
const dining = (v) => (v === 'TAKE_AWAY' ? 'TAKE_AWAY' : 'DINE_IN');

async function lockOrder(c, branchId, orderId) {
    const o = (await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');
    return o;
}

/** เปิดบิลที่ยังไม่มีโต๊ะ — ส่งซ้ำด้วย clientUuid เดิมได้บิลเดิม */
async function openWalkIn(c, branchId, body, ctx) {
    const settings = await settingsOf(c, branchId);
    if (!settings.walkInOrder) {
        throw new ApiError(409, 'สาขานี้ยังไม่เปิดใช้ "รับออเดอร์โดยยังไม่มีโต๊ะ" — เปิดที่ ตั้งค่า › โต๊ะและใบ QR');
    }
    const clientUuid = UUID_RE.test(String(body.clientUuid || '')) ? body.clientUuid : null;
    if (!clientUuid) throw new ApiError(400, 'ต้องส่ง clientUuid เพื่อกันเปิดบิลซ้ำ');
    const dup = (await c.query(
        'SELECT id, order_no FROM cf_order WHERE branch_id = $1 AND client_uuid = $2', [branchId, clientUuid])).rows[0];
    if (dup) return { orderId: dup.id, orderNo: dup.order_no, duplicate: true };

    const shift = await requireOpenShift(c, branchId);
    const menu = await c.query('SELECT 1 FROM product WHERE branch_id = $1 AND active AND deleted_at IS NULL LIMIT 1', [branchId]);
    if (!menu.rows.length) throw new ApiError(409, 'ยังไม่มีเมนู — เชื่อมต่อส่วนกลางก่อนรับออเดอร์');

    const diningOption = dining(body.diningOption);
    const customerName = cleanName(body.customerName);
    const tableLabel = diningOption === 'DINE_IN' ? cleanTableLabel(body.tableLabel) : null;
    const { bdate, orderNo, orderId } = await nextOrderNo(c, branchId);
    await c.query(
        `INSERT INTO cf_order (id, branch_id, order_no, business_date, client_uuid, shift_id,
                               dining_option, status, subtotal, discount, total, rev,
                               channel, service_mode, table_label, customer_name)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'OPEN_TAB',0,0,0,nextval('global_rev'),'STAFF','OPEN_TABLE',$8,$9)`,
        [orderId, branchId, orderNo, bdate, clientUuid, shift.id, diningOption, tableLabel, customerName]);
    await audit(c, branchId, {
        eventType: 'TAB_OPEN_WALKIN', orderId, newStatus: 'OPEN_TAB',
        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
        reason: 'เปิดบิลโดยยังไม่มีโต๊ะ · ' + (diningOption === 'TAKE_AWAY' ? 'กลับบ้าน' : 'ทานที่ร้าน')
            + (customerName ? ' · ' + customerName : ''),
        payload: { diningOption, customerName, tableLabel },
    });
    await touch(c, branchId, 'orders', orderId, 'insert');
    return { orderId, orderNo };
}

/** ผูกโต๊ะให้บิลที่ยังไม่มีโต๊ะ — สร้างการเข้าร้าน (table_session) ให้บิลเดิม รอบที่สั่งไปแล้วตามมาทั้งหมด */
async function assignTable(c, branchId, orderId, body, ctx, opts) {
    const tableId = body.tableId;
    if (!tableId) throw new ApiError(400, 'ต้องเลือกโต๊ะ');
    const o = await lockOrder(c, branchId, orderId);
    if (o.service_mode !== 'OPEN_TABLE') throw new ApiError(409, 'บิลนี้เป็นแบบจ่ายก่อน — ผูกโต๊ะไม่ได้');
    if (o.table_session_id) throw new ApiError(409, 'บิลนี้มีโต๊ะแล้ว — ใช้ "ย้ายโต๊ะ" แทน');
    if (!['OPEN_TAB', 'BILL_REQUESTED'].includes(o.status)) throw new ApiError(409, 'บิลนี้กำลังชำระหรือปิดไปแล้ว');

    const t = (await c.query('SELECT * FROM dining_table WHERE id = $1 AND branch_id = $2 FOR UPDATE', [tableId, branchId])).rows[0];
    if (!t) throw new ApiError(404, 'ไม่พบโต๊ะ');
    if (!t.active) throw new ApiError(409, `โต๊ะ ${t.label} ปิดใช้งานอยู่`);
    const busy = await c.query("SELECT 1 FROM table_session WHERE table_id = $1 AND status <> 'CLOSED'", [tableId]);
    if (busy.rows.length) throw new ApiError(409, `โต๊ะ ${t.label} ไม่ว่าง`);

    const guests = body.guests != null ? Math.max(1, parseInt(body.guests, 10) || 1) : null;
    const sessionId = 'TS-' + orderId.slice(2);
    const token = crypto.randomBytes(12).toString('base64url');
    await c.query(
        `INSERT INTO table_session (id, branch_id, table_id, order_id, status, guests, opened_by, qr_token)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [sessionId, branchId, tableId, orderId, o.status === 'BILL_REQUESTED' ? 'BILL_REQUESTED' : 'OPEN',
         guests, ctx.actorUserId || null, token]);
    await c.query(
        `UPDATE cf_order SET table_session_id = $2, table_label = $3, dining_option = 'DINE_IN',
                rev = nextval('global_rev') WHERE id = $1`, [orderId, sessionId, t.label]);

    // ใบ QR ออกตอนได้โต๊ะ (ตอนเปิดบิลยังไม่รู้ว่าจะนั่งโต๊ะไหน) — พิมพ์ไม่ได้ต้องไม่ทำให้ผูกโต๊ะไม่ได้
    const settings = await settingsOf(c, branchId);
    let printed = false;
    if (settings.autoPrintVisitQr !== false) {
        const url = await visitUrlFor(c, settings, opts && opts.origin, token);
        printed = !!(await queueVisitSlip(c, branchId,
            { orderId, orderNo: o.order_no, tableLabel: t.label, openedAt: new Date(), guests }, url, settings));
    }
    await audit(c, branchId, {
        eventType: 'TABLE_ASSIGN', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: `ผูกบิลกับโต๊ะ ${t.label}`, payload: { tableId, sessionId },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    await touch(c, branchId, 'tables', tableId, 'update');
    return { orderId, tableId, tableLabel: t.label, printed };
}

/** แก้ชื่อลูกค้า · ป้ายโต๊ะ (เฉพาะที่ยังไม่ผูกโต๊ะจริง) · กลับบ้าน/ทานที่ร้าน (เฉพาะที่ยังไม่ผูกโต๊ะ) */
async function setTabInfo(c, branchId, orderId, body, ctx) {
    const o = await lockOrder(c, branchId, orderId);
    if (o.service_mode !== 'OPEN_TABLE') throw new ApiError(409, 'แก้ได้เฉพาะบิลเปิดโต๊ะ');
    if (!EDITABLE.includes(o.status)) throw new ApiError(409, 'บิลนี้ปิดไปแล้ว');
    const seated = !!o.table_session_id;
    let name = o.customer_name, label = o.table_label, dine = o.dining_option;
    if ('customerName' in body) name = cleanName(body.customerName);
    if ('tableLabel' in body || 'diningOption' in body) {
        if (seated) throw new ApiError(409, 'บิลนี้ผูกโต๊ะแล้ว — ใช้ "ย้ายโต๊ะ" แทน');
        if ('diningOption' in body) dine = dining(body.diningOption);
        if ('tableLabel' in body) label = cleanTableLabel(body.tableLabel);
        if (dine === 'TAKE_AWAY') label = null;
    }
    await c.query(
        `UPDATE cf_order SET customer_name = $2, table_label = $3, dining_option = $4,
                rev = nextval('global_rev') WHERE id = $1`, [orderId, name, label, dine]);
    await audit(c, branchId, {
        eventType: 'TAB_INFO', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, payload: { customerName: name, tableLabel: label, diningOption: dine },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, customerName: name, tableLabel: label, diningOption: dine };
}

function registerWalkIn(app, deps) {
    const { tx, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;
    const originOf = (req) => (req.headers['x-forwarded-proto'] || req.protocol) + '://' + req.headers.host;

    app.post('/api/orders/walk-in', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');
        const out = await tx((c) => openWalkIn(c, branchId(), req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'insert', id: out.orderId });
        return out;
    }));

    app.post('/api/orders/:id/assign-table', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');
        const out = await tx((c) => assignTable(c, branchId(), req.params.id, req.body || {}, ctx, { origin: originOf(req) }));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        publish(branchId(), { entity: 'tables', op: 'update', id: out.tableId });
        return out;
    }));

    app.patch('/api/orders/:id/tab-info', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');
        const out = await tx((c) => setTabInfo(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));
}

module.exports = { registerWalkIn, openWalkIn, assignTable, setTabInfo };
