/**
 * ResFlow — โต๊ะ · เปิดโต๊ะ · สั่งเพิ่มเป็นรอบ · QR บนโต๊ะ (P2)
 * ══════════════════════════════════════════════════════════════════
 * บิลเปิดโต๊ะ (service_mode = OPEN_TABLE) ต่างจากบิลจ่ายก่อนตรงที่
 *   - เปิดโดยพนักงาน ได้บิลสถานะ OPEN_TAB ที่ยังไม่มีรายการ
 *   - สั่งได้หลายรอบจากหลายช่องทาง (แท็บเล็ตบนโต๊ะ QR มือถือ พนักงาน POS)
 *     แต่ละรอบเข้าครัวทันที — ผ่าน sendToKitchen ตัวเดียวกับบิลจ่ายก่อน
 *   - เรียกเก็บเงิน → รอชำระ → จ่ายแล้วปิดบิลและปิดโต๊ะ (transition ใน orders.js)
 *
 * ใบ QR ประจำการเข้าร้าน: token อยู่ที่ table_session (การเข้าร้านหนึ่งครั้ง = บิลหนึ่งใบ)
 * พิมพ์แจกลูกค้าตอนเปิดโต๊ะ · ใช้ได้จนปิดบิล · ลูกค้าสแกนดูบิล/เรียกเก็บเงิน (และสั่งเพิ่ม
 * ถ้าเปิด allowTableQr) · แคชเชียร์สแกนใบเพื่อเรียกบิลขึ้นมาปิด (GET /api/visits/:token)
 */
'use strict';
const crypto = require('crypto');
const S = require('../serialize/snapshot');
const { publish } = require('./stream');
const {
    audit, touch, ApiError, settingsOf, branchCode, priceCart, nextOrderNo,
    sendToKitchen, transition, ruleData, reserveStock, requireOpenShift,
} = require('./orders');

const newToken = () => crypto.randomBytes(12).toString('base64url');
const CHANNELS = ['KIOSK', 'TABLE_TABLET', 'TABLE_QR', 'STAFF', 'POS'];

/* ══════════════════════════════════════════════════════════════════
   โต๊ะ
   ══════════════════════════════════════════════════════════════════ */
async function listTables(c, branchId) {
    const r = await c.query(
        `SELECT t.*, s.id AS session_id, s.status AS session_status, s.guests, s.opened_at,
                s.qr_token, o.id AS order_id, o.order_no, o.status AS order_status, o.total
           FROM dining_table t
           LEFT JOIN table_session s ON s.table_id = t.id AND s.status <> 'CLOSED'
           LEFT JOIN cf_order o ON o.id = s.order_id
          WHERE t.branch_id = $1
          ORDER BY t.sort, t.label`, [branchId]);
    return r.rows.map(toTable);
}

function toTable(r) {
    return {
        id: r.id, zone: r.zone, label: r.label, seats: r.seats, sort: r.sort,
        deviceId: r.device_id, active: r.active, qrToken: r.qr_token,
        session: r.session_id ? {
            id: r.session_id, status: r.session_status, guests: r.guests,
            openedAt: r.opened_at, orderId: r.order_id, orderNo: r.order_no,
            orderStatus: r.order_status, total: r.total != null ? Number(r.total) : 0,
        } : null,
    };
}

async function saveTable(c, branchId, id, body, ctx) {
    const label = String(body.label || '').trim();
    if (!label || label.length > 12) throw new ApiError(400, 'ต้องระบุป้ายโต๊ะ (ไม่เกิน 12 ตัวอักษร)');
    const zone = body.zone ? String(body.zone).trim().slice(0, 40) : null;
    const seats = body.seats != null ? parseInt(body.seats, 10) : null;
    const sort = parseInt(body.sort, 10) || 0;
    const deviceId = body.deviceId || null;
    if (deviceId) {
        const d = await c.query("SELECT kind FROM device WHERE id = $1 AND branch_id = $2", [deviceId, branchId]);
        if (!d.rows.length || d.rows[0].kind !== 'TABLE') throw new ApiError(400, 'ผูกได้เฉพาะเครื่องชนิดแท็บเล็ตโต๊ะ');
    }

    const same = await c.query(
        'SELECT id FROM dining_table WHERE branch_id = $1 AND lower(label) = lower($2) AND id IS DISTINCT FROM $3',
        [branchId, label, id || null]);
    if (same.rows.length) throw new ApiError(409, `ป้ายโต๊ะ "${label}" มีอยู่แล้ว`);

    if (!id) {
        const code = await branchCode(c, branchId);
        id = 'T-' + code + '-' + label.replace(/[^0-9A-Za-z]/g, '') + '-' + crypto.randomBytes(2).toString('hex');
        await c.query(
            `INSERT INTO dining_table (id, branch_id, zone, label, seats, sort, device_id, active)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [id, branchId, zone, label, seats, sort, deviceId, body.active !== false]);
    } else {
        const r = await c.query(
            `UPDATE dining_table SET zone = $3, label = $4, seats = $5, sort = $6, device_id = $7, active = $8
              WHERE id = $1 AND branch_id = $2 RETURNING id`,
            [id, branchId, zone, label, seats, sort, deviceId, body.active !== false]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบโต๊ะ');
    }
    await audit(c, branchId, {
        eventType: 'TABLE_UPDATE', actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: 'บันทึกโต๊ะ ' + label, payload: { tableId: id },
    });
    await touch(c, branchId, 'tables', id, 'update');
    return { id };
}

/* ══════════════════════════════════════════════════════════════════
   เปิดโต๊ะ → บิล OPEN_TAB ที่ยังไม่มีรายการ
   ══════════════════════════════════════════════════════════════════ */
/**
 * เปิดโต๊ะจากเครื่องแม่ข่ายเองมักเข้าเว็บด้วย localhost — มือถือลูกค้าสแกนแล้วเปิดไม่ได้
 * ถ้าที่อยู่เป็น localhost / 127.0.0.1 ให้สลับเป็น IP วงแลนของเครื่อง (คงพอร์ตเดิม) · หา IP ไม่เจอก็ใช้ตามเดิม
 */
function reachableOrigin(origin) {
    const m = /^(https?):\/\/(localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i.exec(String(origin || ''));
    if (!m) return origin;
    const { lanAddresses } = require('./rf-ops');
    const ip = lanAddresses(0)[0];
    return ip ? `${m[1]}://${ip.ip}${m[3] ? ':' + m[3] : ''}` : origin;
}

/** ลิงก์ใน QR — ใช้ publicBaseUrl ถ้าตั้งไว้ (ที่อยู่ที่มือถือลูกค้าเข้าถึงได้) ไม่งั้นใช้ที่อยู่ของคำขอ */
function visitUrl(settings, origin, token) {
    const base = (settings.publicBaseUrl || reachableOrigin(origin) || '').replace(/\/+$/, '');
    return `${base}/app/table.html?t=${encodeURIComponent(token)}`;
}

/**
 * ลิงก์ในใบ QR ตามค่าตั้ง — เปิด tableQrViaCloud และสาขาจับคู่ HQ แล้ว → ผ่านคลาวด์ (P6)
 * มือถือคุยกับ HQ ซึ่งฝากคำขอมาให้สาขาทำผ่านช่อง relay · ยังไม่จับคู่ → ที่อยู่ในร้านเหมือนเดิม
 */
async function visitUrlFor(c, settings, origin, token) {
    if (settings.tableQrViaCloud) {
        const n = (await c.query('SELECT hq_url, hq_branch_code, hq_token IS NOT NULL AS paired FROM rf_node')).rows[0];
        if (n && n.paired && n.hq_url && n.hq_branch_code) {
            return `${n.hq_url.replace(/\/+$/, '')}/app/table.html?b=${encodeURIComponent(n.hq_branch_code)}&t=${encodeURIComponent(token)}`;
        }
    }
    return visitUrl(settings, origin, token);
}

/** เข้าคิวพิมพ์ใบ QR ที่เครื่องพิมพ์เคาน์เตอร์ — พิมพ์ไม่ได้ต้องไม่ทำให้เปิดโต๊ะไม่ได้ */
async function queueVisitSlip(c, branchId, v, url, settings) {
    try {
        const { visitSlip } = require('../print/raster');
        const escpos = require('../print/escpos');
        const { enqueue, printerFor } = require('../print/worker');
        const printer = await printerFor(c, branchId, null);
        const width = (printer && printer.paper_width) || settings.receiptWidth || '80mm';
        const doc = visitSlip({ shop: settings.shopName, tableLabel: v.tableLabel, orderNo: v.orderNo,
                                openedAt: v.openedAt, guests: v.guests, url, width,
                                allowOrdering: settings.allowTableQr !== false,
                                dots: printer && printer.print_dots,
                                logo: await require('../print/raster').loadLogo(settings.brandLogo) });
        return await enqueue(c, branchId, {
            orderId: v.orderId, deviceId: printer ? printer.id : null, docType: 'VISIT_QR', paperWidth: width,
            payload: escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height }),
        });
    } catch (err) {
        console.error('[print] สร้างใบ QR ไม่สำเร็จ:', err.message);
        return null;
    }
}

async function openTable(c, branchId, tableId, body, ctx, opts) {
    const t = (await c.query(
        'SELECT * FROM dining_table WHERE id = $1 AND branch_id = $2 FOR UPDATE', [tableId, branchId])).rows[0];
    if (!t) throw new ApiError(404, 'ไม่พบโต๊ะ');
    if (!t.active) throw new ApiError(409, 'โต๊ะนี้ปิดใช้งานอยู่');
    const open = await c.query("SELECT id FROM table_session WHERE table_id = $1 AND status <> 'CLOSED'", [tableId]);
    if (open.rows.length) throw new ApiError(409, `โต๊ะ ${t.label} เปิดอยู่แล้ว`);
    // ยังไม่มีเมนู (สาขาใหม่ยังไม่เชื่อมส่วนกลาง) — เปิดไปก็ได้บิลเปล่าที่สั่งอะไรไม่ได้
    const menu = await c.query('SELECT 1 FROM product WHERE branch_id = $1 AND active AND deleted_at IS NULL LIMIT 1', [branchId]);
    if (!menu.rows.length) throw new ApiError(409, 'ยังไม่มีเมนู — เชื่อมต่อส่วนกลางก่อนเปิดโต๊ะ');

    const shift = await requireOpenShift(c, branchId);
    const { bdate, orderNo, orderId } = await nextOrderNo(c, branchId);
    const sessionId = 'TS-' + orderId.slice(2);
    const guests = body.guests != null ? Math.max(1, parseInt(body.guests, 10) || 1) : null;
    const qrToken = newToken();              // ใบ QR ของการเข้าร้านครั้งนี้

    await c.query(
        `INSERT INTO cf_order (id, branch_id, order_no, business_date, client_uuid, shift_id,
                               dining_option, status, subtotal, discount, total, rev,
                               channel, service_mode, table_session_id, table_label)
         VALUES ($1,$2,$3,$4,$5,$6,'DINE_IN','OPEN_TAB',0,0,0,nextval('global_rev'),
                 $7,'OPEN_TABLE',$8,$9)`,
        [orderId, branchId, orderNo, bdate, crypto.randomUUID(), shift.id,
         ctx.user ? (body.channel === 'STAFF' ? 'STAFF' : 'POS') : 'STAFF', sessionId, t.label]);
    await c.query(
        `INSERT INTO table_session (id, branch_id, table_id, order_id, status, guests, opened_by, qr_token)
         VALUES ($1,$2,$3,$4,'OPEN',$5,$6,$7)`,
        [sessionId, branchId, tableId, orderId, guests, ctx.actorUserId || null, qrToken]);

    const settings = await settingsOf(c, branchId);
    const url = await visitUrlFor(c, settings, opts && opts.origin, qrToken);
    const printed = settings.autoPrintVisitQr !== false
        ? !!(await queueVisitSlip(c, branchId,
            { orderId, orderNo, tableLabel: t.label, openedAt: new Date(), guests }, url, settings))
        : false;

    await audit(c, branchId, {
        eventType: 'TABLE_OPEN', orderId, newStatus: 'OPEN_TAB',
        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
        reason: `เปิดโต๊ะ ${t.label}` + (guests ? ` · ${guests} คน` : ''), payload: { tableId, sessionId, guests },
    });
    await touch(c, branchId, 'orders', orderId, 'insert');
    return { orderId, orderNo, sessionId, tableLabel: t.label, qrUrl: url, printed };
}

/* ══════════════════════════════════════════════════════════════════
   สั่งเพิ่มเป็นรอบ — ทุกช่องทางของบิลเปิดโต๊ะผ่านที่นี่
   ══════════════════════════════════════════════════════════════════ */
async function addRound(c, branchId, orderId, input, ctx, channel) {
    if (!CHANNELS.includes(channel)) throw new ApiError(400, 'ช่องทางไม่ถูกต้อง');
    const cart = Array.isArray(input.cart) ? input.cart : [];
    if (!cart.length) throw new ApiError(400, 'ตะกร้าว่าง');
    const clientUuid = input.clientUuid;
    if (!clientUuid || !/^[0-9a-f-]{36}$/i.test(clientUuid)) {
        throw new ApiError(400, 'ต้องส่ง clientUuid เพื่อกันสั่งซ้ำ');
    }

    // ล็อกบิลก่อน — สองเครื่องกดสั่งพร้อมกันต้องได้คนละรอบ ไม่ใช่เลขรอบชนกัน
    const o = (await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');

    const dup = (await c.query(
        'SELECT round_no, subtotal, status FROM order_round WHERE order_id = $1 AND client_uuid = $2',
        [orderId, clientUuid])).rows[0];
    if (dup) return { orderId, roundNo: dup.round_no, subtotal: Number(dup.subtotal), duplicate: true, pending: dup.status === 'PENDING' };

    if (o.service_mode !== 'OPEN_TABLE') throw new ApiError(409, 'บิลนี้เป็นแบบจ่ายก่อน — สั่งเพิ่มไม่ได้');
    if (o.status === 'BILL_REQUESTED') throw new ApiError(409, 'เรียกเก็บเงินแล้ว — แจ้งพนักงานหากต้องการสั่งเพิ่ม');
    if (o.status !== 'OPEN_TAB') throw new ApiError(409, 'บิลนี้ปิดไปแล้ว');

    const { lines, subtotal } = await priceCart(c, branchId, cart);
    if (input.expectTotal != null && Math.abs(Number(input.expectTotal) - subtotal) > 0.001) {
        throw new ApiError(409, 'ยอดไม่ตรงกับราคาปัจจุบัน กรุณาตรวจสอบรายการอีกครั้ง', { serverTotal: subtotal });
    }
    // ลูกค้าสั่งผ่านใบ QR + สาขาตั้ง "รอพนักงานรับ" → พักรอบไว้ก่อน (ไม่ตัดสต็อก ไม่บวกยอด ไม่เข้าครัว)
    const pending = channel === 'TABLE_QR' && (await settingsOf(c, branchId)).qrOrderMode === 'CONFIRM';
    if (!pending) await reserveStock(c, branchId, lines);

    const last = (await c.query(
        `SELECT COALESCE(max(r.round_no), 0) AS rn,
                (SELECT COALESCE(max(line_no), 0) FROM order_item WHERE order_id = $1) AS ln
           FROM order_round r WHERE r.order_id = $1`, [orderId])).rows[0];
    const roundNo = Number(last.rn) + 1;
    let lineNo = Number(last.ln);

    await c.query(
        `INSERT INTO order_round (order_id, round_no, channel, device_id, user_id, client_uuid, subtotal, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
        [orderId, roundNo, channel, ctx.deviceId || null, ctx.actorUserId || null, clientUuid, subtotal,
         pending ? 'PENDING' : 'SENT']);

    for (const l of lines) {
        lineNo += 1;
        const itemId = `${orderId}-I${lineNo}`;
        await c.query(
            `INSERT INTO order_item (id, order_id, line_no, round_no, product_id, name_snapshot,
                                     serve_type, qty, unit_price, station, item_status, unit_cost)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'DRAFT',$11)`,
            [itemId, orderId, lineNo, roundNo, l.productId, l.nameSnapshot, l.serveType,
             l.qty, l.unitPrice, l.station, l.unitCost]);
        for (const [j, m] of l.mods.entries()) {
            await c.query(
                `INSERT INTO order_item_modifier (order_item_id, sort, group_id, option_id,
                                                  label, short_label, price_delta)
                 VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                [itemId, j, m.groupId, m.optionId, m.label, m.shortLabel, m.priceDelta]);
        }
    }

    if (pending) {
        await audit(c, branchId, {
            eventType: 'ROUND_PENDING', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
            deviceId: ctx.deviceId, ip: ctx.ip, payload: { round: roundNo, channel, lines: lines.length, subtotal },
        });
        await touch(c, branchId, 'orders', orderId, 'update');
        return { orderId, roundNo, subtotal, pending: true };
    }
    await c.query(
        `UPDATE cf_order SET subtotal = subtotal + $2, total = total + $2,
                rev = nextval('global_rev') WHERE id = $1`, [orderId, subtotal]);
    await audit(c, branchId, {
        eventType: 'ROUND_ADDED', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        payload: { round: roundNo, channel, lines: lines.length, subtotal },
    });
    await sendToKitchen(c, branchId, o, ctx, roundNo);
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, roundNo, subtotal };
}

/** พนักงานรับรอบที่ลูกค้าสั่ง (โหมดรอรับ) → ตัดสต็อก · บวกยอด · เข้าครัว เหมือนรอบปกติ */
async function acceptRound(c, branchId, orderId, roundNo, ctx) {
    const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');
    const r = (await c.query('SELECT status, subtotal FROM order_round WHERE order_id = $1 AND round_no = $2 FOR UPDATE', [orderId, roundNo])).rows[0];
    if (!r) throw new ApiError(404, 'ไม่พบรอบนี้');
    if (r.status === 'SENT') return { orderId, roundNo, already: true };        // กดซ้ำ/สองเครื่องกดพร้อมกัน
    if (r.status !== 'PENDING') throw new ApiError(409, 'รอบนี้ถูกปฏิเสธไปแล้ว');
    if (o.status !== 'OPEN_TAB') throw new ApiError(409, 'บิลนี้เรียกเก็บเงินหรือปิดแล้ว — ปฏิเสธรอบนี้ หรือย้อนบิลกลับไปสั่งเพิ่มก่อน');
    const items = (await c.query(`SELECT product_id, qty FROM order_item WHERE order_id = $1 AND round_no = $2 AND item_status = 'DRAFT'`, [orderId, roundNo])).rows;
    await reserveStock(c, branchId, items.map((i) => ({ productId: i.product_id, qty: i.qty })));
    await c.query(`UPDATE order_round SET status = 'SENT' WHERE order_id = $1 AND round_no = $2`, [orderId, roundNo]);
    await c.query(
        `UPDATE cf_order SET subtotal = subtotal + $2, total = total + $2, rev = nextval('global_rev') WHERE id = $1`,
        [orderId, Number(r.subtotal)]);
    await audit(c, branchId, {
        eventType: 'ROUND_ACCEPTED', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, payload: { round: roundNo, subtotal: Number(r.subtotal) },
    });
    await sendToKitchen(c, branchId, o, ctx, roundNo);
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, roundNo };
}

/** พนักงานปฏิเสธรอบที่ลูกค้าสั่ง — รายการถูกยกเลิก ลูกค้าเห็นเหตุผลบนหน้าสั่งอาหาร */
async function rejectRound(c, branchId, orderId, roundNo, reason, ctx) {
    const o = (await c.query('SELECT id FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE', [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบบิล');
    const r = (await c.query('SELECT status FROM order_round WHERE order_id = $1 AND round_no = $2 FOR UPDATE', [orderId, roundNo])).rows[0];
    if (!r) throw new ApiError(404, 'ไม่พบรอบนี้');
    if (r.status === 'REJECTED') return { orderId, roundNo, already: true };
    if (r.status !== 'PENDING') throw new ApiError(409, 'รอบนี้เข้าครัวไปแล้ว — ยกเลิกรายการที่หน้าบิลแทน');
    const why = String(reason || '').trim().slice(0, 120) || null;
    await c.query(`UPDATE order_round SET status = 'REJECTED', reject_reason = $3 WHERE order_id = $1 AND round_no = $2`, [orderId, roundNo, why]);
    await c.query(`UPDATE order_item SET item_status = 'VOID' WHERE order_id = $1 AND round_no = $2`, [orderId, roundNo]);
    await audit(c, branchId, {
        eventType: 'ROUND_REJECTED', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip, reason: why, payload: { round: roundNo },
    });
    await touch(c, branchId, 'orders', orderId, 'update');
    return { orderId, roundNo };
}

/* ══════════════════════════════════════════════════════════════════
   QR บนโต๊ะ — ลูกค้าไม่ได้ล็อกอิน · token คือสิทธิ์ทั้งหมด
   ══════════════════════════════════════════════════════════════════ */

/** จำกัดอัตรา: ต่อ token+IP ภายใน 60 วินาที (หน่วยความจำ — พอสำหรับเครื่องเดียวในสาขา) */
const hits = new Map();
function rateLimit(key, max) {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => now - t < 60000);
    if (arr.length >= max) throw new ApiError(429, 'ส่งคำขอถี่เกินไป รอสักครู่แล้วลองใหม่');
    arr.push(now);
    hits.set(key, arr);
    if (hits.size > 5000) hits.clear();      // กันหน่วยความจำโตไม่หยุด
}

/** รับได้ทั้ง token เปล่าและ URL เต็มที่เครื่องสแกนบาร์โค้ดพิมพ์มา */
function tokenFrom(raw) {
    const s = String(raw || '').trim();
    const m = s.match(/[?&]t=([^&#\s]+)/);
    return m ? decodeURIComponent(m[1]) : s;
}

/**
 * หาการเข้าร้านจาก token บนใบ QR — เฉพาะบิลที่ยังไม่ปิด
 * opts.ordering = true → ต้องเปิด allowTableQr (การสั่งเพิ่ม) · ดูบิล/เรียกเก็บเงินใช้ได้เสมอ
 */
async function visitByToken(c, branchId, raw, opts) {
    const token = tokenFrom(raw);
    if (!token || token.length < 12) throw new ApiError(404, 'อ่านใบ QR ไม่ได้ — สแกนใหม่อีกครั้ง');
    const settings = await settingsOf(c, branchId);
    if (opts && opts.ordering && settings.allowTableQr === false) {
        throw new ApiError(403, 'สาขานี้ไม่เปิดให้สั่งผ่าน QR — สั่งกับพนักงานได้เลย');
    }
    const t = (await c.query(
        `SELECT t.id, t.label, t.zone, s.id AS session_id, s.status AS session_status, s.order_id,
                s.guests, s.opened_at
           FROM table_session s JOIN dining_table t ON t.id = s.table_id
          WHERE s.qr_token = $1 AND s.branch_id = $2 AND s.status <> 'CLOSED'`, [token, branchId])).rows[0];
    if (!t) throw new ApiError(404, 'ใบ QR นี้ใช้ไม่ได้แล้ว — บิลปิดไปแล้ว หรือไม่ใช่ใบของร้านนี้');
    return { t, settings };
}

/** สรุปบิลให้ลูกค้าดู: ไม่มีชื่อพนักงาน ไม่มีข้อมูลการชำระ */
async function tabSummary(c, orderId) {
    const o = (await c.query('SELECT id, order_no, status, total, discount FROM cf_order WHERE id = $1', [orderId])).rows[0];
    const items = (await c.query(
        `SELECT i.round_no, i.name_snapshot, p.name_en, i.qty, i.unit_price, i.item_status,
                COALESCE((SELECT jsonb_agg(label ORDER BY sort) FROM order_item_modifier WHERE order_item_id = i.id), '[]') AS mods,
                -- ชื่ออังกฤษ (P5) สำหรับลูกค้าที่เลือก English · ไม่มีคำแปลใช้ชื่อไทยที่บันทึกไว้
                COALESCE((SELECT jsonb_agg(COALESCE(mo.name_en, m.label) ORDER BY m.sort)
                            FROM order_item_modifier m LEFT JOIN modifier_option mo ON mo.id = m.option_id
                           WHERE m.order_item_id = i.id), '[]') AS mods_en
           FROM order_item i LEFT JOIN product p ON p.id = i.product_id
          WHERE i.order_id = $1 AND i.item_status <> 'VOID'
          ORDER BY i.line_no`, [orderId])).rows;
    // ทุกรอบที่สั่ง (เวลา + สถานะ) — ลูกค้าเห็นว่าแต่ละรอบสั่งตอนไหน ได้ของครบหรือยัง · รอรับ/ปฏิเสธก็อยู่ในนี้
    const rounds = (await c.query(
        `SELECT round_no, status, reject_reason, created_at FROM order_round
          WHERE order_id = $1 ORDER BY round_no`, [orderId])).rows;
    return {
        orderId: o.id, orderNo: o.order_no, status: o.status, total: Number(o.total), discount: Number(o.discount),
        rounds: rounds.map((r) => ({ round: r.round_no, status: r.status, reason: r.reject_reason || null, at: r.created_at })),
        items: items.map((i) => ({ round: i.round_no, name: i.name_snapshot, nameEn: i.name_en || '', qty: i.qty,
            unitPrice: Number(i.unit_price), status: i.item_status, mods: i.mods, modsEn: i.mods_en })),
    };
}

/** เมนูที่ลูกค้าเห็นผ่าน QR — เฉพาะของที่เปิดขาย รูปทรงเดียวกับ bootstrap */
async function publicMenu(c, branchId) {
    const q = async (sql) => (await c.query(sql, [branchId])).rows;
    const categories = await q('SELECT * FROM category WHERE branch_id = $1 AND active ORDER BY sort');
    const products = await q(
        `SELECT p.*, COALESCE(pp.prices, '{}'::jsonb) AS prices FROM product p
           LEFT JOIN LATERAL (SELECT jsonb_object_agg(serve_type, price) AS prices
                                FROM product_price WHERE product_id = p.id) pp ON true
          WHERE p.branch_id = $1 AND p.active AND p.deleted_at IS NULL ORDER BY p.sort, p.id`);
    const rules = await ruleData(c, branchId);
    return {
        categories: categories.map(S.toCategory),
        products: products.map((r) => S.toProduct(r)),
        modifierGroups: rules.modifierGroups,
        modifierOptions: rules.modifierOptions,
        modifierRules: rules.modifierRules,
    };
}

/* ══════════════════════════════════════════════════════════════════ */
function registerTables(app, deps) {
    const { tx, query, branchId } = deps;
    const { context, requirePerm, handle } = deps.helpers;

    const anyStaff = (ctx) => { if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน'); };
    const originOf = (req) => (req.headers['x-forwarded-proto'] || req.protocol) + '://' + req.headers.host;

    app.get('/api/tables', handle(async (req) => {
        const ctx = await context(req);
        anyStaff(ctx);
        return { tables: await listTables({ query }, branchId()) };
    }));

    app.post('/api/tables', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => saveTable(c, branchId(), null, req.body || {}, ctx));
        publish(branchId(), { entity: 'tables', op: 'insert', id: out.id });
        return out;
    }));

    app.patch('/api/tables/:id', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const out = await tx((c) => saveTable(c, branchId(), req.params.id, req.body || {}, ctx));
        publish(branchId(), { entity: 'tables', op: 'update', id: out.id });
        return out;
    }));

    app.post('/api/tables/:id/open', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');      // เสิร์ฟพาลูกค้านั่งแล้วเปิดโต๊ะเองได้ (ไม่แตะเงิน)
        const out = await tx((c) => openTable(c, branchId(), req.params.id, req.body || {}, ctx, { origin: originOf(req) }));
        publish(branchId(), { entity: 'orders', op: 'insert', id: out.orderId });
        publish(branchId(), { entity: 'tables', op: 'update', id: req.params.id });
        return out;
    }));

    /* ── แท็บเล็ตประจำโต๊ะ (device kind TABLE) — ใช้ได้แม้ปิด QR ของลูกค้าอยู่ ── */
    async function myTable(req) {
        const ctx = await context(req);
        if (!ctx.device || ctx.device.kind !== 'TABLE') throw new ApiError(401, 'ใช้ได้เฉพาะแท็บเล็ตโต๊ะที่จับคู่แล้ว');
        const mine = (await listTables({ query }, branchId())).find((t) => t.deviceId === ctx.device.id);
        if (!mine) throw new ApiError(404, 'เครื่องนี้ยังไม่ได้ผูกกับโต๊ะ — ตั้งที่หน้าจัดการโต๊ะ');
        return { ctx, mine };
    }

    /** แท็บเล็ตโต๊ะถามว่าตัวเองอยู่โต๊ะไหน บิลเปิดอยู่ไหม และสั่งอะไรไปแล้ว */
    app.get('/api/tables/mine', handle(async (req) => {
        const { mine } = await myTable(req);
        const tab = mine.session ? await tabSummary({ query }, mine.session.orderId) : null;
        const settings = await settingsOf({ query }, branchId());
        return { table: Object.assign({}, mine, { qrToken: undefined }), tab,
                 shop: { name: settings.shopName, logo: settings.brandLogo } };
    }));

    app.get('/api/tables/mine/menu', handle(async (req) => {
        await myTable(req);
        return publicMenu({ query }, branchId());
    }));

    app.post('/api/tables/mine/request-bill', handle(async (req) => {
        const { ctx, mine } = await myTable(req);
        if (!mine.session) throw new ApiError(409, 'โต๊ะนี้ยังไม่เปิด');
        const out = await tx(async (c) => {
            const o = (await c.query('SELECT status FROM cf_order WHERE id = $1', [mine.session.orderId])).rows[0];
            if (o.status === 'BILL_REQUESTED') return { status: o.status };
            await transition(c, branchId(), mine.session.orderId, 'BILL_REQUESTED',
                { reason: 'ลูกค้าเรียกเก็บเงินจากแท็บเล็ตโต๊ะ' }, ctx);
            return { status: 'BILL_REQUESTED' };
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: mine.session.orderId });
        return out;
    }));

    /** การเข้าร้านที่เปิดอยู่ของโต๊ะนี้ (มี token ของใบ QR) */
    async function openVisitOf(c, tableId) {
        const v = (await c.query(
            `SELECT t.label, s.qr_token, s.order_id, s.guests, s.opened_at, o.order_no
               FROM dining_table t
               JOIN table_session s ON s.table_id = t.id AND s.status <> 'CLOSED'
               JOIN cf_order o ON o.id = s.order_id
              WHERE t.id = $1 AND t.branch_id = $2`, [tableId, branchId()])).rows[0];
        if (!v) throw new ApiError(409, 'โต๊ะนี้ยังไม่เปิด — เปิดโต๊ะก่อนจึงจะมีใบ QR');
        return v;
    }

    /** ใบ QR ของการเข้าร้านครั้งนี้ — แสดงบนจอ (ใช้ตอนเครื่องพิมพ์เสีย) */
    app.get('/api/tables/:id/qr', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');   // เสิร์ฟโชว์ QR บนจอให้ลูกค้าสแกนสั่งเองได้
        const v = await openVisitOf({ query }, req.params.id);
        const url = await visitUrlFor({ query }, await settingsOf({ query }, branchId()), originOf(req), v.qr_token);
        const svg = await require('qrcode').toString(url, { type: 'svg', errorCorrectionLevel: 'M', margin: 1 });
        return { label: v.label, orderNo: v.order_no, url, svg };
    }));

    /** พิมพ์ใบ QR ซ้ำ (ใบหาย / เครื่องพิมพ์กระดาษหมดตอนเปิดโต๊ะ) — token เดิม ใบเก่ายังใช้ได้ */
    app.post('/api/tables/:id/qr/print', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'ORDER_TAKE');
        return tx(async (c) => {
            const v = await openVisitOf(c, req.params.id);
            const settings = await settingsOf(c, branchId());
            const job = await queueVisitSlip(c, branchId(),
                { orderId: v.order_id, orderNo: v.order_no, tableLabel: v.label, openedAt: v.opened_at, guests: v.guests },
                await visitUrlFor(c, settings, originOf(req), v.qr_token), settings);
            if (!job) throw new ApiError(500, 'สร้างใบ QR ไม่สำเร็จ — ใช้ "แสดง QR บนจอ" แทน');
            await audit(c, branchId(), {
                eventType: 'PRINT', orderId: v.order_id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, payload: { docType: 'VISIT_QR', reprint: true },
            });
            return { ok: true, jobId: job };
        });
    }));

    /** แคชเชียร์สแกนใบ QR ของลูกค้า → บิลไหน โต๊ะไหน ยอดเท่าไหร่ */
    app.get('/api/visits/:token', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        return tx(async (c) => {
            const { t } = await visitByToken(c, branchId(), req.params.token);
            const o = (await c.query('SELECT order_no, status, total FROM cf_order WHERE id = $1', [t.order_id])).rows[0];
            return { tableId: t.id, tableLabel: t.label, orderId: t.order_id, orderNo: o.order_no,
                     status: o.status, total: Number(o.total) };
        });
    }));

    /** สั่งเพิ่ม: พนักงาน (POS/STAFF) หรือแท็บเล็ตของโต๊ะนั้นเท่านั้น */
    app.post('/api/orders/:id/rounds', handle(async (req) => {
        const ctx = await context(req);
        let channel;
        if (ctx.user) {
            requirePerm(ctx, 'ORDER_TAKE');
            channel = (req.body || {}).channel === 'STAFF' ? 'STAFF' : 'POS';
        } else if (ctx.device && ctx.device.kind === 'TABLE') {
            const ok = await query(
                `SELECT 1 FROM table_session s JOIN dining_table t ON t.id = s.table_id
                  WHERE s.order_id = $1 AND s.status <> 'CLOSED' AND t.device_id = $2`,
                [req.params.id, ctx.device.id]);
            if (!ok.rows.length) throw new ApiError(403, 'แท็บเล็ตนี้สั่งได้เฉพาะบิลของโต๊ะตัวเอง');
            channel = 'TABLE_TABLET';
        } else {
            throw new ApiError(401, 'ต้องเข้าสู่ระบบ หรือใช้แท็บเล็ตโต๊ะที่จับคู่แล้ว');
        }
        const out = await tx((c) => addRound(c, branchId(), req.params.id, req.body || {}, ctx, channel));
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    /** รับ/ปฏิเสธรอบที่ลูกค้าสั่งผ่านใบ QR (โหมดรอรับ) — พนักงานที่รับเงินได้ */
    for (const act of ['accept', 'reject']) {
        app.post(`/api/orders/:id/rounds/:n/${act}`, handle(async (req) => {
            const ctx = await context(req);
            requirePerm(ctx, 'PAY_RECEIVE');
            const n = parseInt(req.params.n, 10);
            if (!(n >= 1)) throw new ApiError(400, 'เลขรอบไม่ถูกต้อง');
            const out = await tx((c) => (act === 'accept'
                ? acceptRound(c, branchId(), req.params.id, n, ctx)
                : rejectRound(c, branchId(), req.params.id, n, (req.body || {}).reason, ctx)));
            publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
            return out;
        }));
    }

    /* ── ใบ QR ของลูกค้า: ดูบิล · เรียกเก็บเงิน (ได้เสมอ) · สั่งเพิ่ม (ถ้าเปิด allowTableQr) ── */
    const qrCtx = (req, t) => ({
        actorKind: 'KIOSK', actorUserId: null, deviceId: 'QR:' + t.id,
        ip: req.ip && req.ip !== '::1' ? req.ip.replace(/^::ffff:/, '') : null, user: null, device: null,
    });

    app.get('/api/t/:token', handle(async (req) => {
        rateLimit('g:' + req.params.token + req.ip, 60);
        return tx(async (c) => {
            const { t, settings } = await visitByToken(c, branchId(), req.params.token);
            return {
                table: { label: t.label, zone: t.zone },
                shop: { name: settings.shopName, logo: settings.brandLogo },
                tab: await tabSummary(c, t.order_id),
                canOrder: settings.allowTableQr !== false,
                confirmMode: settings.qrOrderMode === 'CONFIRM',      // สั่งแล้วรอพนักงานรับก่อนเข้าครัว
                // จ่ายบิลเองบนมือถือด้วย QR ของ Beam (ยืนยันเอง ปิดบิลได้ทันที)
                canPay: !!settings.payBeamQr && require('../payments').beamOnline(),
            };
        });
    }));

    app.get('/api/t/:token/menu', handle(async (req) => {
        rateLimit('g:' + req.params.token + req.ip, 60);
        return tx(async (c) => {
            await visitByToken(c, branchId(), req.params.token, { ordering: true });
            return publicMenu(c, branchId());
        });
    }));

    app.post('/api/t/:token/rounds', handle(async (req) => {
        rateLimit('r:' + req.params.token + req.ip, 6);
        const out = await tx(async (c) => {
            const { t } = await visitByToken(c, branchId(), req.params.token, { ordering: true });
            return addRound(c, branchId(), t.order_id, req.body || {}, qrCtx(req, t), 'TABLE_QR');
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));

    app.post('/api/t/:token/request-bill', handle(async (req) => {
        rateLimit('r:' + req.params.token + req.ip, 6);
        const out = await tx(async (c) => {
            const { t } = await visitByToken(c, branchId(), req.params.token);
            const o = (await c.query('SELECT status FROM cf_order WHERE id = $1', [t.order_id])).rows[0];
            if (o.status === 'BILL_REQUESTED') return { orderId: t.order_id, status: o.status };
            const wait = await c.query(`SELECT 1 FROM order_round WHERE order_id = $1 AND status = 'PENDING' LIMIT 1`, [t.order_id]);
            if (wait.rows.length) throw new ApiError(409, 'มีรายการที่รอพนักงานรับอยู่ — รอสักครู่หรือเรียกพนักงาน');
            await transition(c, branchId(), t.order_id, 'BILL_REQUESTED',
                { reason: 'ลูกค้าเรียกเก็บเงินผ่าน QR' }, qrCtx(req, t));
            return { orderId: t.order_id, status: 'BILL_REQUESTED' };
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: out.orderId });
        return out;
    }));
}

module.exports = { registerTables, listTables, saveTable, openTable, addRound, queueVisitSlip, visitUrlFor, acceptRound, rejectRound, tabSummary, publicMenu,
                   visitByToken, tokenFrom, visitUrl };
