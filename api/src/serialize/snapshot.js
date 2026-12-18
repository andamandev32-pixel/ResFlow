/**
 * ResFlow — ประกอบข้อมูลจาก PostgreSQL กลับเป็นรูปทรงที่หน้าเว็บรู้จัก
 * ══════════════════════════════════════════════════════════════════
 * นี่คือไฟล์ที่ทำให้ "ไม่ต้องรื้อหน้าเว็บ 9 หน้า" เป็นจริง
 *
 * ฐานข้อมูล normalize (ราคาแยกแถว · เวลาแยกคอลัมน์ · สถานีแยกตาราง)
 * แต่หน้าเว็บอ่านผ่าน CFStore.all()/byId()/where() แบบ synchronous
 * บนโครงเดียวกับ CF_SEED มา 9 หน้า ~132 จุด
 *
 * เราจึง denormalize กลับที่นี่ที่เดียว แลกกับการไม่ต้องแตะ 132 จุดนั้น
 * ถ้าไฟล์นี้คืนรูปทรงเพี้ยนเมื่อไหร่ หน้าเว็บจะพังเงียบ ๆ — จึงมีเทสต์คุมไว้
 *
 * ⚠️ กฎที่ห้ามพลาด
 *    1. product.prices เป็น sparse map — คีย์ที่ไม่มี = ไม่ขายแบบนั้น
 *       ห้ามเติมคีย์ที่ไม่มีแถวใน product_price เป็น 0 เด็ดขาด
 *    2. order.ts ต้องไม่มีคีย์ที่เป็น null (โค้ดเดิมเช็ค `o.ts.paidAt` ตรง ๆ)
 *    3. auditLog.actor รวม USER/SYSTEM/KIOSK กลับเป็นค่าเดียวเหมือนเดิม
 */
'use strict';

/** ตัดคีย์ที่เป็น null/undefined ออก ให้เหมือน object ที่ฝั่ง client เคยสร้างเอง */
function compact(obj) {
    const out = {};
    for (const [k, v] of Object.entries(obj)) if (v != null) out[k] = v;
    return out;
}

const iso = (d) => (d instanceof Date ? d.toISOString() : d || null);
const num = (v) => (v == null ? null : Number(v));

/* ── แปลงทีละแถว ───────────────────────────────────────────── */

function toUser(r) {
    return {
        id: r.id, username: r.username, name: r.name_th, role: r.role,
        active: r.active,
        // ★ ห้ามส่ง password_hash ออกไปเด็ดขาด — snapshot นี้ไปถึงเบราว์เซอร์ทุกเครื่อง
        overrideLimit: r.override_limit == null ? null : Number(r.override_limit),
    };
}

function toDevice(r, onlineCutoffMs) {
    // สถานะมาจาก heartbeat จริง ไม่ใช่คอลัมน์ที่ใครไปตั้งค้างไว้
    const seen = r.last_seen_at ? new Date(r.last_seen_at).getTime() : 0;
    const online = seen > 0 && Date.now() - seen < onlineCutoffMs;
    const out = {
        id: r.id, type: r.kind, name: r.name_th, ip: r.ip, boltPaired: !!r.bolt_connection_id,
        assignedStation: r.assigned_station, assignedCashier: r.assigned_cashier,
        lastSeen: iso(r.last_seen_at),
        status: online ? 'ONLINE' : 'OFFLINE',
    };
    // เครื่องพิมพ์ไม่ส่ง heartbeat (TCP 9100/USB ตอบกลับไม่ได้) — ส่งค่าตั้งไปให้หน้าจัดการเครื่องพิมพ์แทน
    if (r.kind === 'PRINTER') {
        Object.assign(out, {
            conn: r.printer_conn || 'NETWORK',
            printerHost: r.printer_host, printerPort: r.printer_port, printerUsb: r.printer_usb,
            paperWidth: r.paper_width, printDots: r.print_dots, fallbackId: r.fallback_printer_id,
            kioskId: r.serves_kiosk, active: r.active,
        });
    }
    return out;
}

function toCategory(r) {
    return { id: r.id, nameTh: r.name_th, nameEn: r.name_en, sort: r.sort, active: r.active,
             source: r.source || 'BRANCH' };
}

/**
 * สินค้า + ราคา
 * prices มาจาก jsonb_object_agg ฝั่ง SQL แล้ว — แถวที่ไม่มีก็คือคีย์ที่ไม่มี
 */
function toProduct(r, withCost) {
    const prices = {};
    for (const [k, v] of Object.entries(r.prices || {})) prices[k] = Number(v);
    const p = {
        id: r.id, groupTh: r.group_th, nameTh: r.name_th, nameEn: r.name_en,
        categoryId: r.category_id, prices, station: r.station,
        active: r.active, soldOut: r.sold_out, sort: r.sort,
        // null = ไม่นับสต็อก · ตัวเลข = เหลือกี่ชิ้น (0 = หมด)
        stockQty: r.stock_qty == null ? null : Number(r.stock_qty),
        source: r.source || 'BRANCH',     // HQ = เมนูกลาง สาขาแก้ได้แค่สถานะหมด
    };
    if (r.description_th) p.descriptionTh = r.description_th;
    if (r.description_en) p.descriptionEn = r.description_en;
    // ช่วงเวลาขายจากเมนูกลาง (HH:MM) — priceCart ปฏิเสธนอกเวลา หน้าจอลูกค้าขึ้น "นอกเวลาขาย"
    if (r.avail_from && r.avail_to) { p.availFrom = String(r.avail_from).slice(0, 5); p.availTo = String(r.avail_to).slice(0, 5); }
    // ต้นทุนต่อแบบเสิร์ฟ — ใส่เฉพาะเมื่อผู้ขอมีสิทธิ์ (withCost) · sparse เหมือน prices
    if (withCost) {
        p.costs = {};
        for (const [k, v] of Object.entries(r.costs || {})) p.costs[k] = Number(v);
    }
    if (r.recommended) p.recommended = true;      // โค้ดเดิมเช็คด้วย truthiness
    if (r.image_url) p.imageUrl = r.image_url;
    if (r.art_key) p.artKey = r.art_key;
    return p;
}

function toGroup(r) {
    return { id: r.id, nameTh: r.name_th, nameEn: r.name_en || '', type: r.type, required: r.required,
             maxSelect: r.max_select == null ? null : Number(r.max_select), sort: r.sort, active: r.active,
             source: r.source || 'BRANCH' };
}
function toOption(r) {
    return {
        id: r.id, groupId: r.group_id, nameTh: r.name_th, nameEn: r.name_en || '', shortLabel: r.short_label,
        priceDelta: Number(r.price_delta), isDefault: r.is_default, sort: r.sort, active: r.active,
        source: r.source || 'BRANCH',
    };
}
function toRule(r) {
    return compact({
        id: r.id, serveType: r.serve_type, categoryId: r.category_id,
        groupId: r.group_id, sort: r.sort,
    });
}

function toShift(r) {
    return {
        id: r.id, openedAt: iso(r.opened_at), closedAt: iso(r.closed_at),
        openedBy: r.opened_by, closedBy: r.closed_by,
        openingCash: num(r.opening_cash), actualCash: num(r.actual_cash),
        status: r.status, closeNote: r.close_note || null,
    };
}

/**
 * SQL ส่วนครัวของออเดอร์ — ใช้ต่อท้าย FROM cf_order o ทุกที่ที่ส่งออเดอร์ให้หน้าเว็บ
 *   station_status: สถานะรวมต่อสถานี (ทุกรอบพร้อม = READY · มีรอบกำลังทำ = PREPARING · ไม่งั้น QUEUED)
 *   rounds: รายรอบ [{roundNo, channel, createdAt, subtotal, stations:{สถานี: สถานะ}}]
 * บิลจ่ายก่อนมีรอบเดียว (ไม่มีแถว order_round) จึงได้ rounds = [] และ station_status แบบเดิม
 */
const ORDER_KITCHEN_SQL = `
    COALESCE(ss.m, '{}'::jsonb) AS station_status, COALESCE(rd.rounds, '[]'::jsonb) AS rounds`;
const ORDER_KITCHEN_JOIN = `
    LEFT JOIN LATERAL (
        SELECT jsonb_object_agg(station, st) AS m FROM (
            SELECT station,
                   CASE WHEN bool_and(status = 'READY') THEN 'READY'
                        WHEN bool_or(status = 'PREPARING') THEN 'PREPARING' ELSE 'QUEUED' END AS st
              FROM order_station_status WHERE order_id = o.id GROUP BY station) x
    ) ss ON true
    LEFT JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object(
                   'roundNo', r.round_no, 'channel', r.channel, 'createdAt', r.created_at,
                   'subtotal', r.subtotal, 'status', r.status, 'rejectReason', r.reject_reason,
                   'stations', COALESCE((SELECT jsonb_object_agg(s.station, s.status)
                                           FROM order_station_status s
                                          WHERE s.order_id = r.order_id AND s.round_no = r.round_no), '{}'::jsonb))
               ORDER BY r.round_no) AS rounds
          FROM order_round r WHERE r.order_id = o.id
    ) rd ON true`;

/** ออเดอร์ — เวลา 10 คอลัมน์ยุบกลับเป็น ts map และสถานีกลับเป็น stationStatus map */
function toOrder(r) {
    return {
        id: r.id, orderNo: r.order_no, shiftId: r.shift_id,
        createdAt: iso(r.created_at), kioskId: r.kiosk_id, cashierId: r.cashier_id,
        diningOption: r.dining_option, status: r.status, prevStatus: r.prev_status,
        paymentMethod: r.payment_method,
        subtotal: num(r.subtotal), discount: num(r.discount), total: num(r.total),
        stationStatus: r.station_status || {},
        rounds: (r.rounds || []).map((x) => ({
            roundNo: x.roundNo, channel: x.channel, createdAt: x.createdAt,
            subtotal: Number(x.subtotal || 0), stations: x.stations || {},
            status: x.status || 'SENT', rejectReason: x.rejectReason || null,
        })),
        channel: r.channel || 'KIOSK',
        serviceMode: r.service_mode || 'PAY_FIRST',
        tableLabel: r.table_label || null,
        customerName: r.customer_name || null,
        tableSessionId: r.table_session_id || null,
        reprintCount: r.reprint_count,
        helpAt: iso(r.help_at), helpReason: r.help_reason || null,
        helpAckAt: iso(r.help_ack_at), helpAckBy: r.help_ack_by || null,
        recallAt: iso(r.recall_at), recallCount: r.recall_count || 0,
        ts: compact({
            createdAt: iso(r.created_at), paidAt: iso(r.paid_at), sentAt: iso(r.sent_at),
            preparingAt: iso(r.preparing_at), readyAt: iso(r.ready_at),
            servedAt: iso(r.served_at), completedAt: iso(r.completed_at),
            cancelledAt: iso(r.cancelled_at), voidedAt: iso(r.voided_at),
            refundedAt: iso(r.refunded_at),
        }),
        cancelReason: r.cancel_reason,
    };
}

function toOrderItem(r) {
    return {
        id: r.id, orderId: r.order_id, productId: r.product_id,
        nameSnapshot: r.name_snapshot, serveType: r.serve_type, qty: r.qty,
        unitPrice: num(r.unit_price), station: r.station, roundNo: r.round_no || 1,
        mods: (r.mods || []).map((m) => ({
            groupId: m.groupId, optionId: m.optionId, label: m.label,
            shortLabel: m.shortLabel, priceDelta: Number(m.priceDelta || 0),
        })),
        itemStatus: r.item_status,
    };
}

function toPayment(r) {
    return {
        id: r.id, orderId: r.order_id, method: r.method, amount: num(r.amount),
        received: num(r.received), change: num(r.change_amount),
        ref: r.ref, bank: r.bank, txAt: iso(r.tx_at),
        verifiedBy: r.verified_by, verifyMethod: r.verify_method,
        overrideBy: r.override_by, overrideReason: r.override_reason,
        overrideAt: iso(r.override_at),
        status: r.status, createdAt: iso(r.created_at),
    };
}

/** audit — รวม actor_kind กับ actor_user_id กลับเป็นค่าเดียวที่หน้าเว็บคาดหวัง */
function toAudit(r) {
    return {
        id: 'AU-' + r.id, ts: iso(r.ts), eventType: r.event_type, orderId: r.order_id,
        oldStatus: r.old_status, newStatus: r.new_status,
        actor: r.actor_kind === 'USER' ? r.actor_user_id : r.actor_kind,
        device: r.device_id, reason: r.reason, sourceIp: r.source_ip,
    };
}

module.exports = { ORDER_KITCHEN_SQL, ORDER_KITCHEN_JOIN,
    compact, iso, num,
    toUser, toDevice, toCategory, toProduct, toGroup, toOption, toRule,
    toShift, toOrder, toOrderItem, toPayment, toAudit,
};
