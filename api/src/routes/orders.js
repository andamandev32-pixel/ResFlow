/**
 * ResFlow — เส้นทางเขียนของออเดอร์ (§7, §8, §11, §21)
 * ══════════════════════════════════════════════════════════════════
 * เซิร์ฟเวอร์เป็นผู้ตัดสินทุกอย่าง:
 *   · ราคา — คิดใหม่จากฐานเสมอ ไม่เชื่อตัวเลขที่ client ส่งมา
 *   · ตัวเลือก — ตรวจกับกฎ §11 ชุดเดียวกับที่คีออสก์ใช้แสดง
 *   · สถานะ — เดินตาม CF_FLOW ชุดเดียวกับที่หน้าจอใช้สร้างปุ่ม
 *   · เลขออเดอร์ — ออกจากฐาน ไม่ซ้ำและไม่ข้ามเลข
 *
 * ทุกคำสั่งอยู่ในทรานแซกชันเดียวกับ audit log — ถ้าแยกกันเมื่อไหร่ audit จะโกหก
 */
'use strict';
const path = require('path');
const crypto = require('crypto');

const SHARED = path.resolve(__dirname, '..', '..', '..', 'shared');
const { CFFlow } = require(path.join(SHARED, 'cf-flow.js'));
const { CFPricing } = require(path.join(SHARED, 'cf-pricing.js'));
const { CFRulesCore } = require(path.join(SHARED, 'cf-rules.js'));
const { CFPerms, CF_PERMS } = require(path.join(SHARED, 'cf-perms.js'));
const { CF_STATIONS } = require(path.join(SHARED, 'cf-consts.js'));
const { effectiveSettings } = require('../settings');

const { publish } = require('./stream');
const { currentUser } = require('./auth');

/* ══════════════════════════════════════════════════════════════════
   ตัวช่วย
   ══════════════════════════════════════════════════════════════════ */

class ApiError extends Error {
    constructor(status, message, extra) {
        super(message);
        this.status = status;
        Object.assign(this, extra || {});
    }
}

/**
 * วันทำการ ไม่ใช่วันปฏิทิน
 * ร้านปิดหลังเที่ยงคืนได้ ออเดอร์ตี 1 จึงยังเป็นยอดของ "เมื่อวาน"
 * ตัดวันที่ตี 4 ตามที่ร้านกาแฟส่วนใหญ่ใช้
 */
function businessDate(now) {
    const d = new Date(now || Date.now());
    const local = new Date(d.getTime() + 7 * 3600 * 1000);   // Asia/Bangkok
    if (local.getUTCHours() < 4) local.setUTCDate(local.getUTCDate() - 1);
    return local.toISOString().slice(0, 10);
}

/** เขียน audit — ต้องอยู่ในทรานแซกชันเดียวกับสิ่งที่มันบันทึกเสมอ */
async function audit(c, branchId, row) {
    const kind = row.actorKind || (row.actorUserId ? 'USER' : 'SYSTEM');
    await c.query(
        `INSERT INTO audit_log (branch_id, event_type, order_id, old_status, new_status,
                                actor_kind, actor_user_id, device_id, reason, source_ip, payload)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [branchId, row.eventType, row.orderId || null, row.oldStatus || null,
         row.newStatus || null, kind, kind === 'USER' ? row.actorUserId : null,
         row.deviceId || null, row.reason || null, row.ip || null,
         row.payload ? JSON.stringify(row.payload) : null]);
}

/**
 * บอกทุกจอว่ามีอะไรเปลี่ยน — เขียน change_log ที่ /api/stream กับ /api/changes อ่าน
 *
 * outbox (คิวซิงก์ขึ้น HQ) ไม่ได้เขียนที่นี่ — trigger rf_outbox ในฐาน (migration 004)
 * เขียนให้ทุกแถวที่เปลี่ยนในทรานแซกชันเดียวกันอยู่แล้ว ไม่ว่าจะมาจากเส้นทางไหน
 */
async function touch(c, branchId, entity, id, op) {
    const rev = Number((await c.query("SELECT nextval('global_rev') AS v")).rows[0].v);
    await c.query(
        'INSERT INTO change_log (branch_id, entity, entity_id, op, rev) VALUES ($1,$2,$3,$4,$5)',
        [branchId, entity, id, op || 'update', rev]);
    return rev;
}

/** โหลดข้อมูลที่ต้องใช้ตรวจกฎตัวเลือก — รูปทรงเดียวกับที่ shared/cf-rules.js คาดหวัง */
async function ruleData(c, branchId) {
    const g = (await c.query('SELECT * FROM modifier_group WHERE branch_id = $1', [branchId])).rows;
    const o = (await c.query(
        `SELECT o.* FROM modifier_option o JOIN modifier_group g ON g.id = o.group_id
          WHERE g.branch_id = $1`, [branchId])).rows;
    const r = (await c.query('SELECT * FROM modifier_rule WHERE branch_id = $1', [branchId])).rows;
    return {
        // maxSelect ต้องมาด้วย — ไม่งั้นตัวตรวจไม่เห็นเพดาน ยิง API ตรงก็เลือกท็อปปิ้งได้ไม่จำกัด
        // active ต้องมาด้วย — ตัวตรวจกฎตัดกลุ่ม/ตัวเลือกที่ปิดใช้งาน ยิง API ตรงก็สั่งของที่ปิดไม่ได้
        modifierGroups: g.map((x) => ({ id: x.id, nameTh: x.name_th, nameEn: x.name_en || '', type: x.type, required: x.required,
            maxSelect: x.max_select == null ? null : Number(x.max_select), sort: x.sort, active: x.active })),
        modifierOptions: o.map((x) => ({
            id: x.id, groupId: x.group_id, nameTh: x.name_th, nameEn: x.name_en || '', shortLabel: x.short_label,
            priceDelta: Number(x.price_delta), isDefault: x.is_default, sort: x.sort, active: x.active })),
        modifierRules: r.map((x) => ({
            id: x.id, serveType: x.serve_type, categoryId: x.category_id,
            groupId: x.group_id, sort: x.sort })),
    };
}

/** ค่าตั้งที่ใช้จริงของสาขา (รวมชั้น HQ + ล็อกแล้ว) — ห้าม SELECT app_setting ตรง */
async function settingsOf(c, branchId, deviceId) {
    return (await effectiveSettings(c, branchId, deviceId)).settings;
}

/** รหัสสาขา (เช่น MAIN) ใช้นำหน้า id ที่คนอ่าน — HQ เห็นหลายสาขาปนกันต้องแยกออก */
const _codeCache = new Map();
async function branchCode(c, branchId) {
    if (!_codeCache.has(branchId)) {
        const r = await c.query('SELECT code FROM branch WHERE id = $1', [branchId]);
        _codeCache.set(branchId, r.rows.length ? r.rows[0].code : 'X');
    }
    return _codeCache.get(branchId);
}

/* ══════════════════════════════════════════════════════════════════
   คิดราคาตะกร้า — ทางเดียวที่ทุกช่องทางใช้ (คีออสก์ POS พนักงาน แท็บเล็ตโต๊ะ QR)
   คิดใหม่จากฐานเสมอ ไม่เชื่อตัวเลขจาก client
   ══════════════════════════════════════════════════════════════════ */
async function priceCart(c, branchId, cart) {
    const rules = await ruleData(c, branchId);

    /* ── คิดราคาใหม่จากฐาน ไม่เชื่อตัวเลขจาก client ── */
    const lines = [];
    let subtotal = 0;
    for (const [i, l] of cart.entries()) {
        const pr = await c.query(
            `SELECT p.*, COALESCE(pp.prices, '{}'::jsonb) AS prices, pp.costs
               FROM product p
               LEFT JOIN LATERAL (SELECT jsonb_object_agg(serve_type, price) AS prices,
                                         jsonb_object_agg(serve_type, cost) FILTER (WHERE cost IS NOT NULL) AS costs
                                    FROM product_price WHERE product_id = p.id) pp ON true
              WHERE p.id = $1 AND p.branch_id = $2 AND p.deleted_at IS NULL`,
            [l.productId, branchId]);
        const row = pr.rows[0];
        if (!row) throw new ApiError(400, `ไม่พบสินค้า ${l.productId}`);
        if (!row.active) throw new ApiError(409, `"${row.name_th}" ปิดการขายอยู่`);
        // ผู้จัดการอาจกดปิดขายกลางคันตอนลูกค้ากำลังเลือก — ต้องตรวจซ้ำที่นี่
        if (row.sold_out) throw new ApiError(409, `"${row.name_th}" หมดแล้ว`);
        const from = row.avail_from && String(row.avail_from).slice(0, 5), to = row.avail_to && String(row.avail_to).slice(0, 5);
        if (!CFRulesCore.inSaleWindow(from, to, CFRulesCore.shopTime())) {
            throw new ApiError(409, `"${row.name_th}" ขายเฉพาะเวลา ${from}–${to}`);
        }

        const prices = {};
        for (const [k, v] of Object.entries(row.prices || {})) prices[k] = Number(v);
        const product = { id: row.id, prices };

        const unitBase = CFPricing.priceOf(product, l.serveType);
        // priceOf มีราคาสำรองเมื่อไม่ระบุแบบ — แต่ใบสั่งต้องมีแบบจริงเสมอ (ไม่งั้นพังเป็น 500 ตอน INSERT)
        if (unitBase == null || !Object.prototype.hasOwnProperty.call(prices, l.serveType)) {
            throw new ApiError(400, `"${row.name_th}" ไม่มีขายแบบที่เลือก`);
        }

        // client ส่งมาแค่ optionId — ที่เหลือ (กลุ่ม ป้าย ราคาส่วนเพิ่ม) อ่านจากฐานเสมอ
        // จึงไม่มีทางยิง API ตรงเพื่อขอท็อปปิ้งราคา 0 หรือแปะป้ายผิด
        const mods = Array.isArray(l.mods) ? l.mods : [];
        const modRows = [];
        for (const m of mods) {
            const opt = rules.modifierOptions.find((o) => o.id === m.optionId);
            if (!opt) throw new ApiError(400, 'ตัวเลือกไม่ถูกต้อง');
            modRows.push({
                groupId: opt.groupId, optionId: opt.id, label: opt.nameTh,
                shortLabel: opt.shortLabel, priceDelta: Number(opt.priceDelta) || 0,
            });
        }

        // เรียงตามลำดับกลุ่มของกฎ (แบบ → เส้น → น้ำจิ้ม …) ไม่ใช่ลำดับที่ลูกค้าแตะ
        // สลิปครัวพิมพ์ตามลำดับนี้ พ่อครัวต้องเห็น น้ำ/แห้ง กับเส้น ก่อนเสมอ
        const gOrder = CFRulesCore.groupsFor(l.serveType, row.category_id, rules).map((g) => g.id);
        const optSort = (m) => (rules.modifierOptions.find((o) => o.id === m.optionId) || {}).sort || 0;
        modRows.sort((a, b) => (gOrder.indexOf(a.groupId) - gOrder.indexOf(b.groupId)) || (optSort(a) - optSort(b)));

        // ★ ต้องตรวจ "หลัง" เติม groupId แล้วเท่านั้น — ไม่งั้นกลุ่มบังคับจะดูเหมือนยังไม่ถูกเลือก
        //   ทั้งที่ลูกค้าเลือกมาแล้ว (ตัวตรวจจับคู่ mod กับกลุ่มด้วย groupId)
        const problems = CFRulesCore.validate(l.serveType, row.category_id, modRows, rules);
        if (problems.length) throw new ApiError(400, problems[0]);

        const qty = l.qty == null || l.qty === '' ? 1 : Number(l.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 999) throw new ApiError(400, 'จำนวนต้องเป็น 1–999');
        const unitPrice = unitBase + modRows.reduce((s, m) => s + m.priceDelta, 0);
        subtotal += unitPrice * qty;

        // ต้นทุน ณ วันที่ขาย (ไม่รวมท็อปปิ้ง) — แก้ต้นทุนทีหลัง กำไรย้อนหลังไม่เปลี่ยน · ไม่มี = null (ไม่เดากำไร)
        const unitCost = row.costs && row.costs[l.serveType] != null ? Number(row.costs[l.serveType]) : null;
        lines.push({
            lineNo: i + 1, productId: row.id, nameSnapshot: row.name_th,
            serveType: l.serveType, qty, unitPrice, station: row.station, mods: modRows, unitCost,
        });
    }
    return { lines, subtotal };
}

/**
 * ตัดสต็อกของสินค้าที่ "นับจำนวน" (stock_qty ไม่ใช่ NULL) — เรียกหลัง priceCart ในทรานแซกชันเดียวกับที่สร้างบิล/รอบ
 * ล็อกเฉพาะแถวที่นับสต็อก เรียงตาม id (สองบิลล็อกลำดับเดียวกัน ไม่ deadlock) · ไม่พอ = 409 ทั้งใบ
 * เหลือ 0 ตั้ง "หมดวันนี้" ให้เอง (คีออสก์เห็นหลัง refresh) · NULL = ไม่นับ ไม่ทำอะไร
 */
async function reserveStock(c, branchId, lines) {
    const need = {};
    lines.forEach((l) => { need[l.productId] = (need[l.productId] || 0) + l.qty; });
    const stocked = (await c.query(
        `SELECT id, name_th, stock_qty FROM product
          WHERE id = ANY($1) AND branch_id = $2 AND stock_qty IS NOT NULL ORDER BY id FOR UPDATE`,
        [Object.keys(need), branchId])).rows;
    for (const s of stocked) {
        if (s.stock_qty < need[s.id]) {
            throw new ApiError(409, s.stock_qty > 0
                ? `"${s.name_th}" เหลือ ${s.stock_qty} ที่` : `"${s.name_th}" หมดแล้ว`);
        }
    }
    for (const s of stocked) {
        await c.query(
            `UPDATE product SET stock_qty = stock_qty - $2, sold_out = sold_out OR stock_qty - $2 = 0,
                    updated_at = now() WHERE id = $1`, [s.id, need[s.id]]);
        await touch(c, branchId, 'products', s.id, 'update');
    }
}

/** คืนสต็อกของบิลที่ยกเลิกก่อนเข้าครัว — "หมด" ที่ระบบตั้งเอง (สต็อกเป็น 0) ปลดให้ด้วย ที่ผู้จัดการกดเองไม่แตะ */
async function restockOrder(c, branchId, orderId) {
    const back = (await c.query(
        `SELECT i.product_id, sum(i.qty)::int AS n FROM order_item i
           JOIN product p ON p.id = i.product_id AND p.stock_qty IS NOT NULL
          WHERE i.order_id = $1 AND i.item_status <> 'VOID'
            -- รอบที่ลูกค้าสั่งแล้วรอพนักงานรับ ยังไม่เคยตัดสต็อก → ไม่คืน
            AND NOT EXISTS (SELECT 1 FROM order_round r WHERE r.order_id = i.order_id AND r.round_no = i.round_no AND r.status = 'PENDING')
          GROUP BY i.product_id ORDER BY i.product_id`, [orderId])).rows;
    if (!back.length) return;
    await c.query('SELECT 1 FROM product WHERE id = ANY($1) ORDER BY id FOR UPDATE',
        [back.map((b) => b.product_id)]);
    for (const b of back) {
        await c.query(
            `UPDATE product SET sold_out = CASE WHEN stock_qty = 0 THEN false ELSE sold_out END,
                    stock_qty = stock_qty + $2, updated_at = now() WHERE id = $1`, [b.product_id, b.n]);
        await touch(c, branchId, 'products', b.product_id, 'update');
    }
}

/** ออกเลขออเดอร์แบบ atomic — บิลจ่ายก่อนกับบิลเปิดโต๊ะใช้ลำดับเดียวกัน */
async function nextOrderNo(c, branchId) {
    const bdate = businessDate();
    const seq = await c.query(
        `INSERT INTO order_seq (branch_id, business_date, last_no) VALUES ($1, $2, 1)
         ON CONFLICT (branch_id, business_date)
         DO UPDATE SET last_no = order_seq.last_no + 1
         RETURNING last_no`, [branchId, bdate]);
    const orderNo = 'A' + String(seq.rows[0].last_no).padStart(3, '0');
    // O-<สาขา>-<ปปดดวว>-A001 · เลขคิว A001 ซ้ำได้ข้ามสาขาและข้ามวัน แต่ id ต้องไม่ซ้ำที่ HQ
    const orderId = 'O-' + (await branchCode(c, branchId)) + '-' + bdate.slice(2).replace(/-/g, '') + '-' + orderNo;
    return { bdate, orderNo, orderId };
}

/** ช่องทางที่สั่ง — คีออสก์ตัดสินจากเครื่อง พนักงานเลือก POS / STAFF */
function channelOf(ctx, requested) {
    if (!ctx.user && ctx.device) {
        return ctx.device.kind === 'TABLE' ? 'TABLE_TABLET' : 'KIOSK';
    }
    return ['POS', 'STAFF'].includes(requested) ? requested : 'POS';
}

/** ป้ายโต๊ะ/ป้ายตั้งโต๊ะที่ลูกค้ากรอก — สั้น ๆ พิมพ์ลงสลิปครัวได้ */
function cleanTableLabel(v) {
    const t = String(v == null ? '' : v).trim();
    if (!t) return null;
    if (t.length > 12 || !/^[0-9A-Za-zก-๙ -]+$/.test(t)) throw new ApiError(400, 'เลขโต๊ะ/ป้ายไม่ถูกต้อง');
    return t;
}

/* ══════════════════════════════════════════════════════════════════
   สร้างออเดอร์ (บิลจ่ายก่อน)
   input.submitAs = 'WAITING_CASH' | 'WAITING_PAYMENT' → สร้างแล้วส่งไปรอชำระในทรานแซกชันเดียว
   ส่งซ้ำด้วย clientUuid เดิมได้ผลเดิม ไม่ 409 (เดิมต้องยิงสองครั้ง ครั้งที่สองพังเมื่อ retry)
   ══════════════════════════════════════════════════════════════════ */
async function requireOpenShift(c, branchId) {
    // FOR SHARE: ปิดรอบ (FOR UPDATE) กับการรับออเดอร์ต้องต่อคิวกัน — ไม่งั้นบิลหลุดไปอยู่ในรอบที่ปิดแล้ว
    // รอการปิดรอบเสร็จแล้วคำสั่งแรกจะยังมองไม่เห็นรอบใหม่ จึงถามซ้ำอีกครั้ง
    const sql = "SELECT id FROM shift WHERE branch_id = $1 AND status = 'OPEN' FOR SHARE";
    const shift = (await c.query(sql, [branchId])).rows[0] || (await c.query(sql, [branchId])).rows[0];
    if (!shift) throw new ApiError(409, 'ร้านยังไม่เปิดรอบการขาย — แจ้งพนักงาน');
    return shift;
}

async function createOrder(c, branchId, input, ctx) {
    const cart = Array.isArray(input.cart) ? input.cart : [];
    if (!cart.length) throw new ApiError(400, 'ตะกร้าว่าง');

    const clientUuid = input.clientUuid;
    if (!clientUuid || !/^[0-9a-f-]{36}$/i.test(clientUuid)) {
        throw new ApiError(400, 'ต้องส่ง clientUuid เพื่อกันออเดอร์ซ้ำ');
    }

    // กดซ้ำ / retry เพราะ Wi-Fi สะดุด ต้องได้ออเดอร์ใบเดิม ไม่ใช่ใบใหม่
    // คำขอ uuid เดียวกันที่มาพร้อมกันต้องต่อคิว — ตัวหลังจะเห็นบิลของตัวแรกแทนที่จะชน unique
    await c.query('SELECT pg_advisory_xact_lock(hashtext($1))', [branchId + ':' + clientUuid]);
    const dup = await c.query(
        'SELECT id, order_no FROM cf_order WHERE branch_id = $1 AND client_uuid = $2',
        [branchId, clientUuid]);
    if (dup.rows.length) {
        const d = dup.rows[0];
        await submitIfAsked(c, branchId, d.id, input.submitAs, ctx);
        const now = (await c.query('SELECT status, total FROM cf_order WHERE id = $1', [d.id])).rows[0];
        return { orderId: d.id, orderNo: d.order_no, duplicate: true, status: now.status, total: Number(now.total) };
    }
    // ยังไม่เปิดรอบ = ยังไม่รับออเดอร์ ไม่ว่าช่องทางไหน (บิลที่ไม่มีรอบจะหลุดจากยอดปิดรอบ)
    // ต้องอยู่หลังตรวจกดซ้ำ — บิลที่รับไว้แล้วต้องส่งซ้ำได้แม้รอบปิดไปแล้ว
    const shift = await requireOpenShift(c, branchId);
    const tableLabel = cleanTableLabel(input.tableLabel);

    const { lines, subtotal } = await priceCart(c, branchId, cart);

    // client ส่งยอดที่มันคำนวณมาด้วยได้ — ไม่ตรงเมื่อไหร่แปลว่าคนละเวอร์ชันหรือถูกแก้
    if (input.expectTotal != null && Math.abs(Number(input.expectTotal) - subtotal) > 0.001) {
        throw new ApiError(409, 'ยอดไม่ตรงกับราคาปัจจุบัน กรุณาตรวจสอบตะกร้าอีกครั้ง',
            { serverTotal: subtotal });
    }
    await reserveStock(c, branchId, lines);

    const { bdate, orderNo, orderId } = await nextOrderNo(c, branchId);

    await c.query(
        `INSERT INTO cf_order (id, branch_id, order_no, business_date, client_uuid, shift_id,
                               kiosk_id, dining_option, status, payment_method,
                               subtotal, discount, total, rev, channel, service_mode, table_label)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'ORDER_CONFIRMED',$9,$10,0,$10,nextval('global_rev'),
                 $11,'PAY_FIRST',$12)`,
        [orderId, branchId, orderNo, bdate, clientUuid, shift.id,
         // เครื่องที่จับคู่แล้วเป็นเจ้าของบิลตามที่พิสูจน์ได้ ไม่ใช่ตามที่ body บอก
         !ctx.user && ctx.device ? ctx.device.id : (input.kioskId || null),
         input.diningOption === 'TAKE_AWAY' ? 'TAKE_AWAY' : 'DINE_IN',
         input.paymentMethod === 'QR' ? 'QR' : 'CASH', subtotal,
         channelOf(ctx, input.channel), tableLabel]);

    for (const l of lines) {
        const itemId = `${orderId}-I${l.lineNo}`;
        await c.query(
            `INSERT INTO order_item (id, order_id, line_no, product_id, name_snapshot,
                                     serve_type, qty, unit_price, station, item_status, unit_cost)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,'DRAFT',$10)`,
            [itemId, orderId, l.lineNo, l.productId, l.nameSnapshot, l.serveType,
             l.qty, l.unitPrice, l.station, l.unitCost]);
        for (const [j, m] of l.mods.entries()) {
            await c.query(
                `INSERT INTO order_item_modifier (order_item_id, sort, group_id, option_id,
                                                  label, short_label, price_delta)
                 VALUES ($1,$2,$3,$4,$5,$6,$7)`,
                [itemId, j, m.groupId, m.optionId, m.label, m.shortLabel, m.priceDelta]);
        }
    }

    await audit(c, branchId, {
        eventType: 'ORDER_CREATED', orderId, newStatus: 'ORDER_CONFIRMED',
        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, ip: ctx.ip,
        payload: { lines: lines.length, total: subtotal },
    });
    await touch(c, branchId, 'orders', orderId, 'insert');
    // ส่วนลดจากเคาน์เตอร์มาพร้อมการสร้างบิล — ยกเลิกกลางทางจะไม่เหลือบิลค้าง · คีออสก์/แท็บเล็ตส่งมาไม่ได้
    let total = subtotal;
    if (input.discount && Number(input.discount.value) > 0) {
        if (!ctx.user || !CFPerms.can(ctx.user.role, 'PAY_RECEIVE')) throw new ApiError(403, 'บัญชีนี้ให้ส่วนลดไม่ได้');
        ({ total } = await require('./rf-bill').setDiscount(c, branchId, orderId, input.discount, ctx));
    }
    await submitIfAsked(c, branchId, orderId, input.submitAs, ctx);

    return { orderId, orderNo, total };
}

/** ส่งไปรอชำระ ถ้าผู้เรียกขอมา — ถึงแล้วก็ไม่ทำซ้ำ (retry ปลอดภัย) */
async function submitIfAsked(c, branchId, orderId, submitAs, ctx) {
    if (!submitAs) return;
    if (!['WAITING_CASH', 'WAITING_PAYMENT'].includes(submitAs)) {
        throw new ApiError(400, 'submitAs ต้องเป็น WAITING_CASH หรือ WAITING_PAYMENT');
    }
    const st = (await c.query('SELECT status FROM cf_order WHERE id = $1', [orderId])).rows[0].status;
    if (st === 'ORDER_CONFIRMED') await transition(c, branchId, orderId, submitAs, {}, ctx);
}

/* ══════════════════════════════════════════════════════════════════
   เปลี่ยนสถานะ
   ══════════════════════════════════════════════════════════════════ */
async function transition(c, branchId, orderId, newStatus, opts, ctx) {
    // ล็อกแถวไว้ก่อน — สองคนกดพร้อมกันต้องมีคนเดียวที่ผ่าน
    const r = await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
        [orderId, branchId]);
    const o = r.rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');

    const openTable = o.service_mode === 'OPEN_TABLE';
    if (!CFFlow.canGo(o.status, newStatus, o.service_mode)) {
        throw new ApiError(409,
            `เปลี่ยนสถานะจาก "${o.status}" ไปเป็น "${newStatus}" ไม่ได้`,
            { from: o.status });
    }

    const reason = String(opts.reason || '').trim();
    if (CFFlow.needsReason(newStatus) && !reason) {
        throw new ApiError(400, 'ต้องระบุเหตุผลก่อนทำรายการนี้');
    }
    // บิลเปิดโต๊ะที่มีรายการแล้ว อาหารออกไปแล้ว — "ยกเลิก" ไม่ได้ ต้อง "ยกเลิกบิล" พร้อมเหตุผล
    if (openTable && newStatus === 'CANCELLED') {
        const n = Number((await c.query(
            "SELECT count(*)::int AS n FROM order_item WHERE order_id = $1 AND item_status <> 'VOID'",
            [orderId])).rows[0].n);
        if (n > 0) throw new ApiError(409, 'บิลนี้มีรายการแล้ว — ใช้ "ยกเลิกบิล" พร้อมเหตุผลแทน');
    }

    // พนักงานเสิร์ฟยกเลิกได้เฉพาะบิลเปิดโต๊ะที่ยังไม่เก็บเงิน — บิลที่จ่ายแล้วคือการคืนเงิน
    if (newStatus === 'VOIDED' && ctx.user && ctx.user.role === 'WAITER' && (!openTable || o.paid_at)) {
        throw new ApiError(403, 'บิลนี้เก็บเงินแล้วหรือเป็นบิลเคาน์เตอร์ — ให้แคชเชียร์/ผู้จัดการยกเลิก');
    }
    // เงินที่คืนออกจากลิ้นชักของรอบที่เปิดอยู่ตอนนี้ ไม่ใช่รอบที่ขาย
    const givesBack = ['VOIDED', 'REFUNDED'].includes(newStatus) && !!o.paid_at;
    let refundShiftId = null;
    if (givesBack) {
        if (o.payment_method === 'CASH') refundShiftId = (await requireOpenShift(c, branchId)).id;
        else refundShiftId = ((await c.query("SELECT id FROM shift WHERE branch_id = $1 AND status = 'OPEN' FOR SHARE",
            [branchId])).rows[0] || {}).id || null;
    }

    // เสิร์ฟยกเลิกทั้งบิลได้ต่อเมื่อครัวยังไม่เริ่มทำสักรายการ (ผู้จัดการ/แอดมินยกเลิกได้เสมอ)
    if (openTable && newStatus === 'VOIDED' && ctx.user && (CF_PERMS[ctx.user.role] || {}).PAY_OVERRIDE !== true) {
        const started = Number((await c.query(
            "SELECT count(*)::int AS n FROM order_station_status WHERE order_id = $1 AND status <> 'QUEUED'",
            [orderId])).rows[0].n);
        if (started > 0) throw new ApiError(403, 'ครัวเริ่มทำแล้ว — ให้ผู้จัดการยกเลิกบิลนี้');
    }

    const stampCol = {
        paidAt: 'paid_at', sentAt: 'sent_at', preparingAt: 'preparing_at',
        readyAt: 'ready_at', servedAt: 'served_at', completedAt: 'completed_at',
        cancelledAt: 'cancelled_at', voidedAt: 'voided_at', refundedAt: 'refunded_at',
    }[CFFlow.stampFor(newStatus)];

    await c.query(
        `UPDATE cf_order SET prev_status = status, status = $2,
                cancel_reason = COALESCE(NULLIF($3,''), cancel_reason),
                ${stampCol ? stampCol + ' = now(),' : ''}
                rev = nextval('global_rev'), updated_at = now()
          WHERE id = $1`, [orderId, newStatus, reason]);

    await audit(c, branchId, {
        eventType: 'STATUS_CHANGE', orderId, oldStatus: o.status, newStatus,
        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, reason: reason || null, ip: ctx.ip,
    });

    /* ── ผลพลอยได้ที่ต้องอยู่ในทรานแซกชันเดียวกัน ── */

    // ออกจากขั้นรอตรวจ = คนตัดสินแล้ว — บันทึกคู่กับผลที่ระบบอ่านจากสลิป ใช้วัดความแม่น (slip-accuracy)
    // เฉพาะสลิปใบล่าสุด · ระบบปิดบิลเอง (SYSTEM — เช่น Beam ยืนยัน) ไม่ใช่คนตัดสิน จึงไม่บันทึก
    if (o.status === 'PAYMENT_REVIEW' && ['PAID', 'PAYMENT_FAILED', 'CANCELLED'].includes(newStatus) &&
        ctx.actorKind !== 'SYSTEM') {
        await c.query(
            `UPDATE payment_slip SET review_outcome = $2, reviewed_by = $3, reviewed_at = now()
              WHERE id = (SELECT max(id) FROM payment_slip WHERE order_id = $1)`,
            [orderId, newStatus === 'PAID' ? 'CONFIRMED' : 'REJECTED', ctx.actorUserId || null]);
    }
    if (newStatus === 'WAITING_CASH' || newStatus === 'WAITING_PAYMENT') {
        await c.query('UPDATE cf_order SET payment_method = $2 WHERE id = $1',
            [orderId, newStatus === 'WAITING_CASH' ? 'CASH' : 'QR']);
    }
    if (newStatus === 'BILL_REQUESTED') {
        await c.query('UPDATE cf_order SET bill_requested_at = now() WHERE id = $1', [orderId]);
        await c.query("UPDATE table_session SET status = 'BILL_REQUESTED' WHERE order_id = $1 AND status <> 'CLOSED'", [orderId]);
    }
    if (newStatus === 'OPEN_TAB') {
        await c.query("UPDATE table_session SET status = 'OPEN' WHERE order_id = $1 AND status <> 'CLOSED'", [orderId]);
    }

    // ชำระแล้ว → บันทึกการชำระ แล้ว
    //   จ่ายก่อน: ส่งเข้าครัวทันที (§44 "Verify Before Forward")
    //   เปิดโต๊ะ: อาหารออกไปครบแล้ว → ปิดบิลและปิดโต๊ะ
    if (newStatus === 'PAID') {
        await c.query('UPDATE cf_order SET cashier_id = $2 WHERE id = $1',
            [orderId, ctx.actorUserId || null]);
        await settlePayment(c, branchId, o, opts, ctx);
        // QR ที่ยังค้างอยู่ใช้ไม่ได้อีก — ไม่งั้นลูกค้าอาจโอนซ้ำหลังจ่ายเงินสดไปแล้ว
        await c.query('UPDATE payment_qr SET cancelled_at = now() WHERE order_id = $1 AND cancelled_at IS NULL', [orderId]);
        await queueAutoReceipt(c, branchId, orderId, ctx);
        if (openTable) {
            await touch(c, branchId, 'orders', orderId, 'update');
            return transition(c, branchId, orderId, 'COMPLETED', {}, ctx);
        }
        await sendToKitchen(c, branchId, o, ctx, 1);
    }

    // บิลเปิดโต๊ะจบแล้ว (จ่ายครบ / ยกเลิก) → ปิดโต๊ะ และเปลี่ยน QR ของโต๊ะ
    if (openTable && ['COMPLETED', 'CANCELLED', 'VOIDED'].includes(newStatus)) {
        await closeSession(c, orderId);
    }

    // คืนสต็อก — เฉพาะบิลจ่ายก่อนที่ยกเลิกก่อนเข้าครัว (ของยังไม่ถูกทำ) · บิลเปิดโต๊ะส่งเข้าครัวทุกรอบทันที ไม่คืน
    // ต้องอ่านรายการก่อนบรรทัดข้างล่างตั้ง VOID
    if (['CANCELLED', 'VOIDED'].includes(newStatus) && !openTable && !o.sent_at) {
        await restockOrder(c, branchId, orderId);
    }

    // ยกเลิก / คืนเงิน → เอารายการออกจากบอร์ดครัว
    if (['CANCELLED', 'VOIDED', 'REFUNDED'].includes(newStatus)) {
        // void_with_bill = ยังขายอยู่ตอนคืนเงินทั้งบิล (รายงานต้องนับไว้ในวันที่ขาย) ไม่รวมรายการที่ยกเลิกไปก่อนแล้ว
        await c.query("UPDATE order_item SET item_status = 'VOID', void_with_bill = true WHERE order_id = $1 AND item_status <> 'VOID'", [orderId]);
        if (newStatus === 'REFUNDED') {
            await c.query(
                "UPDATE payment SET status = 'REFUNDED', updated_at = now() WHERE order_id = $1",
                [orderId]);
        } else if (givesBack) {
            // ยกเลิกบิลที่จ่ายแล้ว = ต้องคืนเงินเหมือนกัน
            await c.query(
                "UPDATE payment SET status = 'REFUNDED', updated_at = now() WHERE order_id = $1 AND status = 'PAID'",
                [orderId]);
        }
        if (refundShiftId) {
            await c.query('UPDATE cf_order SET refund_shift_id = $2 WHERE id = $1', [orderId, refundShiftId]);
        }
    }

    await touch(c, branchId, 'orders', orderId, 'update');
    return { ok: true, status: newStatus };
}

/**
 * ปิดการเข้าร้านของบิลนี้ — ใบ QR ของลูกค้าใช้ไม่ได้ตั้งแต่ตอนนี้
 * (token อยู่ที่ table_session และค้นเฉพาะ session ที่ยังไม่ CLOSED)
 */
async function closeSession(c, orderId) {
    await c.query(
        `UPDATE table_session SET status = 'CLOSED', closed_at = now()
          WHERE order_id = $1 AND status <> 'CLOSED'`, [orderId]);
}

/**
 * การจ่ายสำเร็จ — ทางเดียวที่ทุกช่องทางของผู้ให้บริการใช้ (Beam QR · Beam Bolt)
 * เดินบิลไปถึง PAID ด้วยผังสถานะเดิม แล้วให้ transition('PAID') ทำส่วนที่เหลือ
 *   จ่ายก่อน → เข้าครัว · เปิดโต๊ะ → ปิดบิล ปิดใบ QR
 * เรียกซ้ำได้ปลอดภัย (poller ถามซ้ำ / webhook มาซ้ำ) — บิลที่จ่ายแล้วคืน { already: true }
 * ลูกค้าจ่ายช้าหลัง QR หมดเวลา (PAYMENT_TIMEOUT) ยังรับเงินได้ผ่าน PAYMENT_REVIEW — เงินเข้าแล้วห้ามทิ้ง
 */
const AWAITING_TRANSFER = ['WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW'];
const PAID_OR_LATER = ['PAID', 'SENT_TO_KITCHEN', 'PREPARING', 'READY', 'SERVED', 'COMPLETED'];
async function settlePaid(c, branchId, orderId, pay, ctx) {
    const o = (await c.query('SELECT status, service_mode FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
        [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
    if (PAID_OR_LATER.includes(o.status)) return { already: true, status: o.status };

    // หาเส้นทางจากสถานะตอนนี้ไปถึง PAID ตามผังของโหมดบิลนั้น
    const via = { OPEN_TAB: 'BILL_REQUESTED', BILL_REQUESTED: 'WAITING_PAYMENT', PAYMENT_TIMEOUT: 'PAYMENT_REVIEW',
                  PAYMENT_FAILED: 'WAITING_PAYMENT', ORDER_CONFIRMED: 'WAITING_PAYMENT' };
    const path = [];
    let cur = o.status;
    for (let i = 0; i < 4 && !CFFlow.canGo(cur, 'PAID', o.service_mode); i++) {
        const next = via[cur];
        if (!next || !CFFlow.canGo(cur, next, o.service_mode)) {
            throw new ApiError(409, `บิลอยู่ในสถานะ "${cur}" รับชำระไม่ได้ — ตรวจที่หน้าแคชเชียร์`);
        }
        path.push(next);
        cur = next;
    }
    for (const st of path) {
        await transition(c, branchId, orderId, st, { reason: 'รับชำระผ่าน ' + (pay.provider || pay.method) }, ctx);
    }
    return transition(c, branchId, orderId, 'PAID', {
        method: pay.method, provider: pay.provider, providerRef: pay.ref, ref: pay.ref,
        bank: pay.provider || null, received: pay.received, verifyMethod: pay.verifyMethod,
    }, ctx);
}

async function settlePayment(c, branchId, order, opts, ctx) {
    const amount = Number(order.total);
    const method = opts.method || order.payment_method || 'CASH';

    // เพดานการยืนยันแทน — เช็คที่เซิร์ฟเวอร์ ไม่ใช่แค่ disable ปุ่ม
    if (opts.override) {
        const limit = CFPerms.overrideLimitFor(ctx.user, await settingsOf(c, branchId));
        if (limit != null && amount > limit) {
            throw new ApiError(403,
                `ยอด ฿${amount.toFixed(2)} เกินเพดานที่ยืนยันแทนได้ (฿${Number(limit).toFixed(2)})`);
        }
        if (!String(opts.reason || '').trim()) {
            throw new ApiError(400, 'การยืนยันแทนต้องระบุเหตุผล');
        }
    }

    // ใครตัดสินว่าจ่ายแล้ว — เชื่อ opts.verifyMethod เฉพาะที่เซิร์ฟเวอร์เรียกเอง (ctx SYSTEM)
    // คำขอจากหน้าเว็บส่งอะไรมาก็เป็น STAFF เสมอ
    const verifyMethod = ctx.actorKind === 'SYSTEM' && ['CAMERA', 'GATEWAY'].includes(opts.verifyMethod)
        ? opts.verifyMethod : 'STAFF';

    const existing = (await c.query(
        "SELECT * FROM payment WHERE order_id = $1 AND status <> 'REFUNDED' ORDER BY created_at LIMIT 1",
        [order.id])).rows[0];

    const received = opts.received != null ? Number(opts.received) : null;
    if (method === 'CASH' && received != null && !(received >= amount)) {
        throw new ApiError(400, `รับเงินน้อยกว่ายอดที่ต้องชำระ (฿${amount.toFixed(2)})`);
    }
    const change = received != null ? Math.max(0, received - amount) : null;
    const paymentId = existing ? existing.id : 'PM-' + crypto.randomBytes(6).toString('hex');

    if (existing) {
        await c.query(
            `UPDATE payment SET status = 'PAID', amount = $2, received = $3, change_amount = $4,
                    ref = COALESCE($5, ref), bank = COALESCE($6, bank),
                    tx_at = COALESCE(tx_at, now()), verified_by = $7,
                    override_by = $8, override_reason = $9,
                    override_at = CASE WHEN $8::text IS NULL THEN NULL ELSE now() END,
                    verify_method = $10, updated_at = now()
              WHERE id = $1`,
            [paymentId, amount, received, change, opts.ref || null, opts.bank || null,
             ctx.actorUserId || 'SYSTEM',
             opts.override ? ctx.actorUserId : null, opts.override ? opts.reason : null, verifyMethod]);
    } else {
        await c.query(
            `INSERT INTO payment (id, branch_id, order_id, method, amount, received,
                                  change_amount, ref, bank, tx_at, status, verified_by,
                                  override_by, override_reason, override_at, verify_method)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,now(),'PAID',$10,$11,$12,
                     CASE WHEN $11::text IS NULL THEN NULL ELSE now() END, $13)`,
            [paymentId, branchId, order.id, method, amount, received, change,
             opts.ref || null, opts.bank || null, ctx.actorUserId || 'SYSTEM',
             opts.override ? ctx.actorUserId : null, opts.override ? opts.reason : null, verifyMethod]);
    }

    // ผู้ให้บริการ (Beam) — เก็บ chargeId ไว้ใช้ตอนคืนเงิน · วิธีจ่ายจริงลงบิลด้วย (บัตร/QR/e-wallet)
    if (opts.provider) {
        await c.query('UPDATE payment SET provider = $2, provider_ref = $3, method = $4 WHERE id = $1',
            [paymentId, opts.provider, opts.providerRef || null, method]);
    }
    await c.query('UPDATE cf_order SET payment_method = $2 WHERE id = $1', [order.id, method]);

    await audit(c, branchId, {
        eventType: opts.override ? 'PAYMENT_OVERRIDE'
            : (method === 'CASH' ? 'PAYMENT_RECEIVED' : 'PAYMENT_VERIFIED'),
        orderId: order.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
        deviceId: ctx.deviceId, reason: opts.override ? opts.reason : null, ip: ctx.ip,
        payload: { amount, method },
    });
    await touch(c, branchId, 'payments', paymentId, existing ? 'update' : 'insert');
}

/** ใบเสร็จคือหลักฐานว่าร้านได้เงินแล้ว — บิลที่ยังไม่จ่าย / ยกเลิก / คืนเงิน ห้ามออก (ทั้งพิมพ์และพรีวิว) */
function assertReceiptable(o) {
    if (PAID_OR_LATER.includes(o.status)) return;
    throw new ApiError(409, ['REFUNDED', 'VOIDED', 'CANCELLED'].includes(o.status)
        ? 'ออเดอร์นี้ถูกยกเลิก/คืนเงินแล้ว — ออกใบเสร็จไม่ได้'
        : 'ออเดอร์นี้ยังไม่ได้ชำระเงิน — ออกใบเสร็จไม่ได้');
}

/** วาดใบเสร็จ — ออกที่เครื่องของเคาน์เตอร์ ไม่ผูกสถานีครัว · ใช้ทั้งกดพิมพ์เองและพิมพ์อัตโนมัติ */
async function renderReceipt(c, branchId, o, wantWidth) {
    assertReceiptable(o);
    const { receipt, loadLogo } = require('../print/raster');
    const escpos = require('../print/escpos');
    const { printerFor } = require('../print/worker');

    const items = await itemsForStation(c, o.id, null);
    const pay = (await c.query(
        "SELECT * FROM payment WHERE order_id = $1 AND status = 'PAID' LIMIT 1", [o.id])).rows[0] || null;
    const branch = (await c.query('SELECT * FROM branch WHERE id = $1', [branchId])).rows[0];
    const cashier = o.cashier_id
        ? (await c.query('SELECT name_th FROM app_user WHERE id = $1', [o.cashier_id])).rows[0]
        : null;

    const printer = await printerFor(c, branchId, null);
    const width = wantWidth || (printer && printer.paper_width) || '80mm';
    const settings = await settingsOf(c, branchId);
    const doc = receipt({
        order: { ...o, orderNo: o.order_no }, items, payment: pay, branch, width,
        cashier: cashier ? cashier.name_th : null, dots: printer && printer.print_dots,
        settings, logo: await loadLogo(settings.brandLogo),
    });
    const payload = escpos.document({
        bitmap: doc.bitmap, width: doc.width, height: doc.height,
        openDrawer: !!(pay && pay.method === 'CASH'),   // เงินสดเท่านั้นที่ต้องเปิดลิ้นชัก
    });
    return { payload, printer, width };
}

/**
 * ใบเสร็จอัตโนมัติเมื่อชำระแล้ว (ยกจาก cafeflow) — เงินสดเปิดลิ้นชักให้ด้วย · ปิดได้ที่ ภาพรวม › เครื่องพิมพ์
 * ยังไม่ได้ตั้งเครื่องพิมพ์เคาน์เตอร์ → ข้าม · พิมพ์ไม่ได้ต้องไม่ทำให้รับเงินไม่ได้
 */
async function queueAutoReceipt(c, branchId, orderId, ctx) {
    try {
        const st = await settingsOf(c, branchId);
        if (st.autoPrintReceipt === false) return;
        // คีออสก์ยืนยันการจ่ายเอง (สลิปผ่านกล้อง / Beam) แล้วพิมพ์ใบเสร็จให้ลูกค้าที่ตู้ — เคาน์เตอร์ข้ามได้ถ้าร้านตั้งไว้
        // แคชเชียร์รับเงินสด/ยืนยันแทน (verify_method = STAFF) ยังพิมพ์ตามเดิม
        if (!st.counterReceiptOnKioskPaid) {
            const k = (await c.query(
                `SELECT 1 FROM cf_order o JOIN payment p ON p.order_id = o.id AND p.status = 'PAID'
                  WHERE o.id = $1 AND o.channel = 'KIOSK' AND p.verify_method IN ('CAMERA','GATEWAY') LIMIT 1`,
                [orderId])).rows.length;
            if (k) return;
        }
        const { enqueue, printerFor, targetOf } = require('../print/worker');
        const p = await printerFor(c, branchId, null);
        if (!p || !targetOf(p, false)) return;
        // อ่านแถวใหม่ — cashier_id และการชำระเพิ่งบันทึกในทรานแซกชันนี้
        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1', [orderId])).rows[0];
        const { payload, printer, width } = await renderReceipt(c, branchId, o);
        const jobId = await enqueue(c, branchId, {
            orderId, deviceId: printer.id, docType: 'RECEIPT', paperWidth: width, payload,
        });
        // ใบนี้คือต้นฉบับ — ใบที่กดพิมพ์ทีหลังนับเป็นพิมพ์ซ้ำ
        await c.query('UPDATE cf_order SET reprint_count = reprint_count + 1 WHERE id = $1', [orderId]);
        await audit(c, branchId, {
            eventType: 'PRINT', orderId, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
            deviceId: ctx.deviceId, ip: ctx.ip, payload: { docType: 'RECEIPT', auto: true, width, jobId },
        });
    } catch (err) {
        console.error('[print] สร้างใบเสร็จอัตโนมัติไม่สำเร็จ:', err.message);
    }
}

/**
 * ส่ง "รอบ" หนึ่งเข้าครัว — ทางเดียวที่ของเข้าครัว ทั้งบิลจ่ายก่อน (รอบ 1 ตอนจ่ายแล้ว)
 * และบิลเปิดโต๊ะ (ทุกรอบ ทันทีที่สั่ง) · สถานะของบิลเปลี่ยนเฉพาะบิลจ่ายก่อน
 */
async function sendToKitchen(c, branchId, order, ctx, roundNo) {
    const rn = roundNo || 1;
    const stations = (await c.query(
        'SELECT DISTINCT station FROM order_item WHERE order_id = $1 AND round_no = $2',
        [order.id, rn])).rows;

    for (const s of stations) {
        await c.query(
            `INSERT INTO order_station_status (order_id, round_no, station, status, printed_at)
             VALUES ($1, $2, $3, 'QUEUED', now())
             ON CONFLICT (order_id, round_no, station) DO NOTHING`, [order.id, rn, s.station]);
        // สลิปครัวเข้าคิวในทรานแซกชันเดียวกับที่ออเดอร์เข้าครัว
        // ถ้าออเดอร์ถูก rollback ตั๋วต้องไม่ถูกพิมพ์ตามไปด้วย
        await queueKitchenSlip(c, branchId, order, s.station, rn);
    }
    await c.query("UPDATE order_item SET item_status = 'QUEUED' WHERE order_id = $1 AND round_no = $2",
        [order.id, rn]);

    if (order.service_mode === 'OPEN_TABLE') {
        await audit(c, branchId, {
            eventType: 'ROUND_SENT', orderId: order.id, actorKind: 'SYSTEM',
            deviceId: ctx.deviceId, ip: ctx.ip,
            payload: { round: rn, stations: stations.map((x) => x.station) },
        });
        return;
    }
    await c.query(
        `UPDATE cf_order SET prev_status = status, status = 'SENT_TO_KITCHEN',
                sent_at = now(), rev = nextval('global_rev'), updated_at = now()
          WHERE id = $1`, [order.id]);

    await audit(c, branchId, {
        eventType: 'STATUS_CHANGE', orderId: order.id, oldStatus: 'PAID',
        newStatus: 'SENT_TO_KITCHEN', actorKind: 'SYSTEM', deviceId: ctx.deviceId, ip: ctx.ip,
        payload: { stations: stations.map((x) => x.station) },
    });
}

/* ══════════════════════════════════════════════════════════════════
   งานพิมพ์ (§19)
   ══════════════════════════════════════════════════════════════════ */

/** ดึงรายการของสถานีเดียวพร้อมตัวเลือก — สลิปครัวแยกใบต่อสถานี */
async function itemsForStation(c, orderId, station, roundNo) {
    const r = await c.query(
        `SELECT i.*, COALESCE(m.mods, '[]'::jsonb) AS mods
           FROM order_item i
           LEFT JOIN LATERAL (
               SELECT jsonb_agg(jsonb_build_object('label', label, 'short_label', short_label)
                      ORDER BY sort) AS mods
                 FROM order_item_modifier WHERE order_item_id = i.id
           ) m ON true
          WHERE i.order_id = $1 AND ($2::text IS NULL OR i.station = $2)
            AND ($3::int IS NULL OR i.round_no = $3)
          ORDER BY i.line_no`, [orderId, station || null, roundNo || null]);
    return r.rows;
}

/**
 * เข้าคิวสลิปครัว — วาดเป็นบิตแมปตั้งแต่ตอนนี้เลย
 * เก็บ byte ที่พร้อมส่งไว้ในคิว ไม่ใช่วาดตอนจะพิมพ์ เพราะถ้าเมนูถูกแก้ระหว่าง
 * ที่ตั๋วยังค้างคิว สิ่งที่พิมพ์ออกมาต้องเป็นสิ่งที่ลูกค้าสั่ง ไม่ใช่เมนูเวอร์ชันใหม่
 */
async function queueKitchenSlip(c, branchId, order, station, roundNo) {
    try {
        const { kitchenSlip } = require('../print/raster');
        const escpos = require('../print/escpos');
        const { enqueue, printerFor, slipShop } = require('../print/worker');

        const printer = await printerFor(c, branchId, station);
        const width = (printer && printer.paper_width) || '58mm';
        const items = await itemsForStation(c, order.id, station, roundNo);
        if (!items.length) return null;

        const label = (CF_STATIONS[station] && CF_STATIONS[station].label) || station;
        const doc = kitchenSlip({ order, items, station, stationLabel: label, width, roundNo,
                                  dots: printer && printer.print_dots,
                                  ...await slipShop(c, branchId, await settingsOf(c, branchId)) });
        const payload = escpos.document({ bitmap: doc.bitmap, width: doc.width, height: doc.height });

        return await enqueue(c, branchId, {
            orderId: order.id, deviceId: printer ? printer.id : null,
            docType: 'KITCHEN_SLIP', paperWidth: width, payload,
        });
    } catch (err) {
        // พิมพ์ไม่ได้ต้องไม่ทำให้ขายไม่ได้ — ครัวยังเห็นตั๋วบน KDS อยู่
        console.error('[print] สร้างสลิปครัวไม่สำเร็จ:', err.message);
        return null;
    }
}

/* ══════════════════════════════════════════════════════════════════
   สถานีทำเสร็จ (§21)
   ══════════════════════════════════════════════════════════════════ */
async function setStationReady(c, branchId, orderId, station, ctx, roundNo) {
    const o = (await c.query(
        'SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
        [orderId, branchId])).rows[0];
    if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
    const openTable = o.service_mode === 'OPEN_TABLE';
    // บิลเปิดโต๊ะ: ครัวทำต่อได้แม้ลูกค้ากำลังเรียกเก็บเงิน — สถานะบิลไม่เกี่ยวกับครัว
    if (openTable ? ['CANCELLED', 'VOIDED', 'REFUNDED'].includes(o.status)
                  : !['SENT_TO_KITCHEN', 'PREPARING'].includes(o.status)) {
        throw new ApiError(409, 'ออเดอร์นี้ไม่ได้อยู่ในขั้นตอนการผลิต');
    }

    // ไม่ระบุรอบ = รอบเก่าสุดของสถานีนี้ที่ยังไม่เสร็จ
    let rn = roundNo != null ? parseInt(roundNo, 10) : null;
    if (rn == null) {
        rn = (await c.query(
            `SELECT min(round_no) AS r FROM order_station_status
              WHERE order_id = $1 AND station = $2 AND status <> 'READY'`, [orderId, station])).rows[0].r;
        if (rn == null) throw new ApiError(409, 'สถานีนี้กดพร้อมไปแล้ว');
    }

    const upd = await c.query(
        `UPDATE order_station_status SET status = 'READY', ready_at = now(), ready_by = $4
          WHERE order_id = $1 AND station = $2 AND round_no = $3 AND status <> 'READY' RETURNING station`,
        [orderId, station, rn, ctx.actorUserId || null]);
    if (!upd.rows.length) throw new ApiError(409, 'สถานีนี้กดพร้อมไปแล้ว');

    await c.query(
        "UPDATE order_item SET item_status = 'READY' WHERE order_id = $1 AND station = $2 AND round_no = $3 AND item_status <> 'VOID'",
        [orderId, station, rn]);

    // ★ ออเดอร์เป็น READY ต่อเมื่อ "ทุกสถานี" พร้อม — เช็คในทรานแซกชันเดียวกับที่เขียน
    //   จึงไม่มีทางที่สองสถานีกดพร้อมกันแล้วทั้งคู่คิดว่าตัวเองไม่ใช่คนสุดท้าย
    const remaining = Number((await c.query(
        `SELECT count(*)::int AS n FROM order_station_status
          WHERE order_id = $1 AND status <> 'READY'`, [orderId])).rows[0].n);

    const next = remaining === 0 ? 'READY' : 'PREPARING';
    if (!openTable && o.status !== next) {
        await c.query(
            `UPDATE cf_order SET prev_status = status, status = $2,
                    ${next === 'READY' ? 'ready_at' : 'preparing_at'} = now(),
                    rev = nextval('global_rev'), updated_at = now()
              WHERE id = $1`, [orderId, next]);
        await audit(c, branchId, {
            eventType: 'STATUS_CHANGE', orderId, oldStatus: o.status, newStatus: next,
            actorKind: ctx.actorKind, actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
        });
    }

    await audit(c, branchId, {
        eventType: 'STATION_READY', orderId,
        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId, deviceId: ctx.deviceId,
        ip: ctx.ip, payload: { station, round: rn, remaining },
    });
    await touch(c, branchId, 'orders', orderId, 'update');

    return { ok: true, station, round: rn, remaining, orderStatus: openTable ? o.status : next };
}

/* ══════════════════════════════════════════════════════════════════
   ลงทะเบียน route
   ══════════════════════════════════════════════════════════════════ */
function registerOrders(app, { pool, tx, query, branchId }) {

    /**
     * ผู้กระทำของ request นี้ — คน หรือ อุปกรณ์ที่จับคู่ไว้
     *
     * ★ ตัวตนของอุปกรณ์มาจาก cookie ที่เซิร์ฟเวอร์ออกให้ตอนจับคู่เท่านั้น
     *   header `X-CF-Device` เป็นสิ่งที่ client ประกาศเอง ใครก็ปลอมได้
     *   จึงใช้ได้แค่เป็นข้อมูลประกอบใน audit ห้ามใช้ตัดสินสิทธิ์
     */
    async function context(req) {
        const { currentDevice } = require('./devices');
        const user = await currentUser(query, req);
        const device = user ? null : await currentDevice(query, req);
        const ip = req.ip ? req.ip.replace(/^::ffff:/, '') : null;

        return {
            user,
            device,
            actorKind: user ? 'USER' : (device ? 'KIOSK' : 'SYSTEM'),
            actorUserId: user ? user.id : null,
            // ถ้าไม่มีตัวตนที่พิสูจน์ได้ ก็บันทึกสิ่งที่ client อ้างไว้ดูย้อนหลัง
            // แต่จะไม่ถูกใช้ตัดสินว่าทำอะไรได้บ้าง
            deviceId: device ? device.id : (req.headers['x-cf-device'] || null),
            claimedDeviceId: device ? null : (req.headers['x-cf-device'] || null),
            ip,
        };
    }

    function requirePerm(ctx, key) {
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        if (!CFPerms.can(ctx.user.role, key)) throw new ApiError(403, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
    }

    const handle = (fn) => async (req, reply) => {
        try {
            return await fn(req, reply);
        } catch (err) {
            if (err instanceof ApiError) {
                return reply.code(err.status).send({ error: err.message, ...err });
            }
            // unique violation จาก client_uuid / จ่ายซ้ำ — ตอบให้รู้เรื่อง ไม่ใช่ 500 เปล่า ๆ
            if (err.code === '23505') {
                req.log.warn({ err: err.detail }, 'unique violation');
                return reply.code(409).send({ error: 'รายการนี้ถูกบันทึกไปแล้ว' });
            }
            // รหัสใน URL ที่ไม่ใช่ตัวเลข/เกินช่วง — คำขอผิด ไม่ใช่เซิร์ฟเวอร์พัง
            if (err.code === '22P02' || err.code === '22003') {
                return reply.code(400).send({ error: 'รูปแบบข้อมูลไม่ถูกต้อง' });
            }
            req.log.error(err);
            return reply.code(500).send({ error: 'เกิดข้อผิดพลาดที่เซิร์ฟเวอร์' });
        }
    };

    /**
     * อุปกรณ์ที่สร้างออเดอร์แทนลูกค้าได้ — ต้องเป็นคีออสก์ที่จับคู่แล้วเท่านั้น
     * (พนักงานที่ล็อกอินก็สร้างได้ เช่นรับออเดอร์ที่เคาน์เตอร์แทนลูกค้า)
     */
    function requireKioskOrUser(ctx) {
        if (ctx.user) return;
        if (ctx.device && ctx.device.kind === 'KIOSK') return;
        throw new ApiError(401, ctx.claimedDeviceId
            ? 'เครื่องนี้ยังไม่ได้จับคู่กับร้าน — ขอรหัสจับคู่จากผู้จัดการ'
            : 'ต้องเข้าสู่ระบบก่อน');
    }

    /** คีออสก์แตะได้เฉพาะบิลที่ตัวเองสร้าง */
    async function kioskOwns(c, ctx, orderId) {
        const o = (await c.query('SELECT kiosk_id FROM cf_order WHERE id = $1 AND branch_id = $2',
            [orderId, branchId()])).rows[0];
        if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
        if (o.kiosk_id !== ctx.device.id) throw new ApiError(403, 'ออเดอร์นี้ไม่ได้สั่งจากเครื่องนี้');
    }

    /* ── สร้างออเดอร์ — คีออสก์ที่จับคู่แล้วเรียกได้โดยไม่ต้องล็อกอิน ── */
    app.post('/api/orders', handle(async (req) => {
        const ctx = await context(req);
        requireKioskOrUser(ctx);
        const out = await tx((c) => createOrder(c, branchId(), req.body || {}, ctx));
        publish(branchId(), { entity: 'orders', op: 'insert', id: out.orderId });
        return out;
    }));

    /* ── เปลี่ยนสถานะ ── */
    app.post('/api/orders/:id/transition', handle(async (req) => {
        const ctx = await context(req);
        const to = (req.body || {}).status;

        // คีออสก์เปลี่ยนได้เฉพาะช่วงที่ลูกค้ายังถือออเดอร์อยู่ ที่เหลือต้องเป็นพนักงาน
        const KIOSK_ALLOWED = ['WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW'];
        if (!ctx.user) {
            requireKioskOrUser(ctx);
            if (!KIOSK_ALLOWED.includes(to)) {
                throw new ApiError(403, 'คีออสก์เปลี่ยนสถานะนี้ไม่ได้ — ต้องให้พนักงานทำ');
            }
        } else if (!CFPerms.canTransition(ctx.user.role, to)) {
            throw new ApiError(403, 'บัญชีนี้ไม่มีสิทธิ์ทำรายการนี้');
        }

        const out = await tx(async (c) => {
            // เปลี่ยนสถานะก่อน (ตรวจผังและเหตุผล) แล้วค่อยคืนเงินที่ Beam ในทรานแซกชันเดียวกัน
            // Beam คืนไม่สำเร็จ → ทั้งก้อนย้อนกลับ บิลไม่เป็น REFUNDED ทั้งที่เงินยังไม่ได้คืน
            // key ของการคืนผูกกับ payment — กดซ้ำหลังพังกลางทางไม่คืนเงินสองรอบ
            // provider/providerRef/verifyMethod ตั้งได้จากเซิร์ฟเวอร์เท่านั้น (settlePaid) — ไม่รับจากหน้าเว็บ
            let body = { ...(req.body || {}), provider: undefined, providerRef: undefined };
            if (!ctx.user) await kioskOwns(c, ctx, req.params.id);
            // พนักงานกดว่า "จ่ายแล้ว" กับบิลที่รอเงินโอน หรือปิดด้วยวิธีที่ไม่ใช่เงินสด = ยืนยันแทนระบบเสมอ
            // (ต้องมีเหตุผล · ไม่เกินเพดาน) ไม่เชื่อว่าหน้าเว็บจะส่ง override มาเอง
            // รับเงินสด (method CASH) ไปนับในลิ้นชักตอนปิดรอบอยู่แล้ว
            if (to === 'PAID' && body.method !== 'CASH') {
                const cur = (await c.query(
                    'SELECT status, payment_method FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
                    [req.params.id, branchId()])).rows[0];
                const method = body.method || (cur && cur.payment_method) || 'CASH';
                if (cur && (AWAITING_TRANSFER.includes(cur.status) || method !== 'CASH')) body = { ...body, override: true };
            }
            const r = await transition(c, branchId(), req.params.id, to, body, ctx);
            if (to === 'REFUNDED' || to === 'VOIDED') {
                const refundId = await require('../payments').refundIfBeam(c, branchId(), req.params.id, (req.body || {}).reason);
                if (refundId) {
                    await audit(c, branchId(), { eventType: 'REFUND_PROVIDER', orderId: req.params.id,
                        actorKind: ctx.actorKind, actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
                        payload: { provider: 'BEAM', refundId } });
                }
            }
            return r;
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    /* ── สถานีทำเสร็จ ── */
    app.post('/api/orders/:id/stations/:station/ready', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'KITCHEN');
        const out = await tx((c) =>
            setStationReady(c, branchId(), req.params.id, req.params.station, ctx, (req.body || {}).roundNo));
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    /* ── บันทึกการพิมพ์ (§19 reprint ต้องตรวจสอบย้อนหลังได้) ── */
    app.post('/api/orders/:id/print', handle(async (req) => {
        const ctx = await context(req);
        requireKioskOrUser(ctx);
        if (!ctx.user) await kioskOwns({ query }, ctx, req.params.id);
        const docType = (req.body || {}).docType || 'receipt';
        await tx(async (c) => {
            if (docType === 'receipt') {
                await c.query(
                    `UPDATE cf_order SET reprint_count = reprint_count + 1,
                            rev = nextval('global_rev') WHERE id = $1 AND branch_id = $2`,
                    [req.params.id, branchId()]);
            }
            await audit(c, branchId(), {
                eventType: 'PRINT', orderId: req.params.id,
                actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
                deviceId: ctx.deviceId, ip: ctx.ip, payload: { docType },
            });
            await touch(c, branchId(), 'orders', req.params.id, 'update');
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return { ok: true };
    }));

    /* ── พิมพ์ใบเสร็จจริงที่เครื่องพิมพ์ความร้อน ── */
    app.post('/api/orders/:id/receipt', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        const { enqueue } = require('../print/worker');

        const out = await tx(async (c) => {
            const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2',
                [req.params.id, branchId()])).rows[0];
            if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');

            const { payload, printer, width } = await renderReceipt(c, branchId(), o, req.body && req.body.width);
            const jobId = await enqueue(c, branchId(), {
                orderId: o.id, deviceId: printer ? printer.id : null,
                docType: 'RECEIPT', paperWidth: width, payload,
            });

            await c.query(
                `UPDATE cf_order SET reprint_count = reprint_count + 1,
                        rev = nextval('global_rev') WHERE id = $1`, [o.id]);
            await audit(c, branchId(), {
                eventType: 'PRINT', orderId: o.id, actorKind: ctx.actorKind,
                actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
                payload: { docType: 'RECEIPT', width, jobId },
            });
            await touch(c, branchId(), 'orders', o.id, 'update');
            return { ok: true, jobId, width };
        });
        publish(branchId(), { entity: 'orders', op: 'update', id: req.params.id });
        return out;
    }));

    /** สถานะคิวพิมพ์ — หน้าภาพรวมใช้เตือนเมื่อมีใบค้าง */
    app.get('/api/print/queue', handle(async (req) => {
        const ctx = await context(req);
        if (!ctx.user) throw new ApiError(401, 'ต้องเข้าสู่ระบบก่อน');
        const r = await query(
            `SELECT status, count(*)::int AS n FROM print_job
              WHERE branch_id = $1 AND created_at > now() - interval '1 day'
              GROUP BY status`, [branchId()]);
        // ชื่อเครื่องกับเลขออเดอร์ติดมาด้วย — แคชเชียร์ต้องรู้ว่าใบไหน ออกเครื่องไหน โดยไม่ต้องเดา
        const failed = await query(
            `SELECT j.id, j.order_id, o.order_no, j.doc_type, j.attempts, j.last_error, j.created_at,
                    j.device_id, d.name_th AS printer
               FROM print_job j
               LEFT JOIN cf_order o ON o.id = j.order_id
               LEFT JOIN device d ON d.id = j.device_id
              WHERE j.branch_id = $1 AND j.status = 'FAILED'
              ORDER BY j.id DESC LIMIT 50`, [branchId()]);
        const by = {};
        r.rows.forEach((x) => { by[x.status] = x.n; });
        return { counts: by, failed: failed.rows };
    }));

    /** สั่งพิมพ์ใบที่ล้มอีกครั้ง — กระดาษหมดแล้วเติมเสร็จต้องกดต่อได้ */
    app.post('/api/print/jobs/:id/retry', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'PAY_RECEIVE');
        // เลือกเครื่องอื่นได้ — เครื่องเดิมกระดาษหมด/เสีย ส่งไปออกเครื่องที่ใช้ได้แทน
        const to = (req.body || {}).deviceId || null;
        if (to) {
            const d = await query(
                `SELECT id FROM device WHERE id = $1 AND branch_id = $2 AND kind = 'PRINTER' AND active`,
                [to, branchId()]);
            if (!d.rows.length) throw new ApiError(400, 'ไม่พบเครื่องพิมพ์ที่เลือก');
        }
        const r = await query(
            `UPDATE print_job SET status = 'QUEUED', attempts = 0, last_error = NULL,
                    device_id = COALESCE($3, device_id)
              WHERE id = $1 AND branch_id = $2 AND status = 'FAILED' RETURNING id, order_id`,
            [req.params.id, branchId(), to]);
        if (!r.rows.length) throw new ApiError(404, 'ไม่พบงานพิมพ์ที่ล้มเหลว');
        await audit({ query }, branchId(), {
            eventType: 'PRINT', orderId: r.rows[0].order_id, actorKind: ctx.actorKind,
            actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip,
            reason: 'สั่งพิมพ์ซ้ำงานที่พิมพ์ไม่ออก', payload: { jobId: req.params.id, to },
        });
        return { ok: true, jobId: String(r.rows[0].id) };
    }));

    return { context, requirePerm, requireKioskOrUser, kioskOwns, handle,
             audit, touch, ApiError, businessDate, settingsOf, branchCode,
             priceCart, nextOrderNo, sendToKitchen, closeSession, channelOf, settlePaid };
}

module.exports = { registerOrders, createOrder, transition, setStationReady,
                   queueKitchenSlip, itemsForStation,
                   audit, touch, ApiError, businessDate, settingsOf, branchCode,
                   priceCart, nextOrderNo, sendToKitchen, closeSession, cleanTableLabel, channelOf, ruleData, settlePaid,
                   reserveStock, restockOrder, requireOpenShift, assertReceiptable };
