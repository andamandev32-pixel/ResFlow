/**
 * ResFlow — ชั้นช่องทางชำระเงิน (P3)
 * ══════════════════════════════════════════════════════════════════
 * charge = ความพยายามเก็บเงินหนึ่งครั้ง (ตาราง payment_charge)
 *   beam/QR       — QR พร้อมเพย์ของ Beam ยืนยันการจ่ายเอง ไม่ต้องตรวจสลิป
 *   beam/TERMINAL — สั่งยอดไปเครื่อง Beam Bolt ที่ผูกกับคีออสก์/POS ลูกค้าแตะบัตร/สแกนที่เครื่อง
 * QR พร้อมเพย์ของร้าน (ทางสำรอง) และเงินสดยังใช้ทางเดิมใน routes/payments.js / transition
 *
 * ลำดับการเริ่ม: บันทึก charge (PENDING) → เรียก Beam นอกทรานแซกชัน → เก็บ ref
 *   ไม่ถือ lock ของบิลไว้ระหว่างรอ Beam (นานได้ถึง 8 วินาที)
 *   idempotency key ผูกกับ charge — เรียกซ้ำไม่กลายเป็นเก็บเงินสองครั้ง
 * ผลการจ่ายตัดสินที่ poller.js (เครื่องสาขาถาม Beam เอง) แล้วไปจบที่ settlePaid() ทางเดียว
 */
'use strict';
const crypto = require('crypto');
const beam = require('./beam-client');
const { ApiError, settingsOf, branchCode, transition, settlePaid, audit, touch } = require('../routes/orders');

/* ── สุขภาพของ Beam: สำเร็จ/ล้มครั้งล่าสุด — ใช้ตัดสินว่าจะโชว์ปุ่ม Beam หรือ QR สำรอง ── */
const health = { lastOk: 0, lastErr: 0, lastErrMsg: '' };
function markOk() { health.lastOk = Date.now(); }
function markErr(err) {
    if (err && (err.kind === 'NETWORK' || err.kind === 'SERVER')) {
        health.lastErr = Date.now();
        health.lastErrMsg = err.message;
    }
}
/** Beam ใช้ได้ไหม: ตั้งค่าบัญชีแล้ว และไม่มี error เครือข่ายใน 30 วินาทีหลังสุดที่ใหม่กว่าครั้งที่สำเร็จ */
function beamOnline() {
    if (!beam.configured()) return false;
    return !(health.lastErr > health.lastOk && Date.now() - health.lastErr < 30000);
}

/** ช่องทางที่เครื่องนี้ใช้ได้ตอนนี้ — หน้าจอวาดปุ่มตามนี้ */
async function availableMethods(c, branchId, deviceId) {
    const { effectiveSettings } = require('../settings');
    const s = (await effectiveSettings(c, branchId, deviceId)).settings;
    const online = beamOnline();
    let bolt = false;
    if (deviceId) {
        const d = (await c.query('SELECT bolt_connection_id FROM device WHERE id = $1 AND branch_id = $2',
            [deviceId, branchId])).rows[0];
        bolt = !!(d && d.bolt_connection_id);
    }
    const beamQr = !!s.payBeamQr && online;
    const boltCard = !!s.payBoltCard && online && bolt;
    const staticQr = !!s.payStaticQr && (!s.staticQrOnlyWhenOffline || !(s.payBeamQr && online));
    return {
        beamConfigured: beam.configured(), beamOnline: online,
        methods: { beamQr, boltCard, staticQr, cash: !!s.payCash },
        boltPaired: bolt,
    };
}

const newId = async (c, branchId) => 'CG-' + (await branchCode(c, branchId)) + '-' + crypto.randomBytes(5).toString('hex');

/**
 * เริ่มเก็บเงินผ่าน Beam
 * @param {object} p { orderId, channel:'QR'|'TERMINAL', deviceId (เครื่องที่เริ่ม), boltDeviceId?, pool, tx, ctx }
 * @returns {{chargeId, channel, expiresAt, display}}
 */
async function startCharge(branchId, p) {
    const { tx, ctx } = p;
    if (!['QR', 'TERMINAL'].includes(p.channel)) throw new ApiError(400, 'ช่องทางไม่ถูกต้อง');

    // ── ขั้น 1: ตรวจบิล + ยกเลิก charge เก่า + บันทึก charge ใหม่ (ในทรานแซกชัน) ──
    const prep = await tx(async (c) => {
        const s = await settingsOf(c, branchId);
        if (!beam.configured()) throw new ApiError(409, 'ยังไม่ได้ตั้งค่าบัญชี Beam ของร้าน');
        if (p.channel === 'QR' && !s.payBeamQr) throw new ApiError(409, 'สาขานี้ปิดการจ่าย QR ผ่าน Beam');
        if (p.channel === 'TERMINAL' && !s.payBoltCard) throw new ApiError(409, 'สาขานี้ปิดการจ่ายที่เครื่อง Bolt');

        const o = (await c.query('SELECT * FROM cf_order WHERE id = $1 AND branch_id = $2 FOR UPDATE',
            [p.orderId, branchId])).rows[0];
        if (!o) throw new ApiError(404, 'ไม่พบออเดอร์');
        // พาบิลเข้าสู่ "รอชำระ" ก่อน: เปิดโต๊ะที่ยังกินอยู่ / เรียกเก็บเงินแล้ว / ล้มครั้งก่อน
        // / บิลเปิดโต๊ะที่เลือกเงินสดไว้แล้วเปลี่ยนใจมาแตะบัตร (ถอยกลับไปเรียกเก็บเงินก่อน)
        const steps = {
            OPEN_TAB: ['BILL_REQUESTED', 'WAITING_PAYMENT'],
            BILL_REQUESTED: ['WAITING_PAYMENT'],
            PAYMENT_FAILED: ['WAITING_PAYMENT'],
            WAITING_CASH: o.service_mode === 'OPEN_TABLE' ? ['BILL_REQUESTED', 'WAITING_PAYMENT'] : [],
        }[o.status] || [];
        for (const st of steps) await transition(c, branchId, o.id, st, {}, ctx);
        const st = (await c.query('SELECT status, total FROM cf_order WHERE id = $1', [o.id])).rows[0];
        if (st.status !== 'WAITING_PAYMENT') {
            throw new ApiError(409, `บิลอยู่ในสถานะที่เริ่มจ่ายไม่ได้ (${st.status})`);
        }
        if (!(Number(st.total) > 0)) throw new ApiError(409, 'บิลนี้ไม่มียอดให้ชำระ');

        let boltConnectionId = null;
        if (p.channel === 'TERMINAL') {
            const devId = p.boltDeviceId || p.deviceId;
            const d = devId ? (await c.query('SELECT bolt_connection_id FROM device WHERE id = $1 AND branch_id = $2',
                [devId, branchId])).rows[0] : null;
            if (!d || !d.bolt_connection_id) throw new ApiError(409, 'เครื่องนี้ยังไม่ได้ผูกเครื่อง Beam Bolt');
            boltConnectionId = d.bolt_connection_id;
        }

        // charge เก่าที่ค้าง (ลูกค้าเปลี่ยนใจจาก QR เป็นบัตร) — ยกเลิกในฐานก่อน ส่วน Bolt สั่งยกเลิกที่ Beam ภายหลัง
        const old = (await c.query(
            "UPDATE payment_charge SET status = 'CANCELED', failure_code = 'REPLACED' WHERE order_id = $1 AND status = 'PENDING' RETURNING *",
            [o.id])).rows;

        const id = await newId(c, branchId);
        const sec = p.channel === 'QR' ? (s.qrTimeoutSec || 60) : (s.boltExpirySec || 120);
        const expiresAt = new Date(Date.now() + sec * 1000);
        const key = crypto.randomUUID();
        await c.query(
            `INSERT INTO payment_charge (id, branch_id, order_id, provider, channel, amount, device_id,
                                         idempotency_key, expires_at)
             VALUES ($1,$2,$3,'BEAM',$4,$5,$6,$7,$8)`,
            [id, branchId, o.id, p.channel, st.total, p.deviceId || null, key, expiresAt]);
        await audit(c, branchId, {
            eventType: 'CHARGE_STARTED', orderId: o.id, actorKind: ctx.actorKind, actorUserId: ctx.actorUserId,
            deviceId: ctx.deviceId, ip: ctx.ip, payload: { chargeId: id, channel: p.channel, amount: Number(st.total) },
        });
        return { id, key, amount: Number(st.total), expiresAt, sec, boltConnectionId, old, orderId: o.id };
    });

    // ── ขั้น 2: เรียก Beam (นอกทรานแซกชัน) ──
    for (const o of prep.old) await cancelAtProvider(o).catch(() => {});
    let display;
    let ref;
    try {
        if (p.channel === 'QR') {
            const r = await beam.createQrCharge({ amount: prep.amount, referenceId: prep.id,
                expiresAt: prep.expiresAt, idempotencyKey: prep.key });
            ref = r.chargeId;
            const img = r.encodedImage || {};
            display = { type: 'QR_IMAGE', imageBase64: img.imageBase64Encoded || null, rawData: img.rawData || null };
        } else {
            const r = await beam.createBoltIntent({ amount: prep.amount, boltConnectionId: prep.boltConnectionId,
                referenceId: prep.id, expirySec: prep.sec, idempotencyKey: prep.key, note: 'ResFlow ' + prep.orderId });
            ref = r.id;
            display = { type: 'TERMINAL' };
        }
        markOk();
    } catch (err) {
        markErr(err);
        await tx((c) => c.query("UPDATE payment_charge SET status = 'FAILED', failure_code = $2 WHERE id = $1",
            [prep.id, 'START_' + (err.kind || 'ERROR')]));
        throw new ApiError(err.kind === 'NETWORK' || err.kind === 'SERVER' ? 503 : 409, err.message || 'เริ่มชำระไม่สำเร็จ');
    }

    // ── ขั้น 3: เก็บ ref ของ Beam ── (poller เริ่มถามได้ตั้งแต่ตอนนี้)
    await tx(async (c) => {
        await c.query('UPDATE payment_charge SET provider_ref = $2 WHERE id = $1', [prep.id, ref]);
        await touch(c, branchId, 'orders', prep.orderId, 'update');
    });
    return { chargeId: prep.id, channel: p.channel, amount: prep.amount, expiresAt: prep.expiresAt, display };
}

/** ยกเลิกที่ฝั่ง Beam — QR ไม่มีคำสั่งยกเลิก (หมดอายุเอง) · Bolt ต้องสั่งยกเลิกให้หน้าจอเครื่องกลับมาว่าง */
async function cancelAtProvider(ch) {
    if (ch.provider !== 'BEAM' || ch.channel !== 'TERMINAL' || !ch.provider_ref) return;
    try { await beam.cancelBoltIntent(ch.provider_ref, 'cancel-' + ch.id); markOk(); }
    catch (err) { markErr(err); throw err; }
}

/** ลูกค้ากดยกเลิก / เปลี่ยนวิธีจ่าย */
async function cancelCharge(branchId, chargeId, p) {
    const ch = await p.tx(async (c) => {
        const r = (await c.query(
            "UPDATE payment_charge SET status = 'CANCELED', failure_code = 'USER_CANCELED' WHERE id = $1 AND branch_id = $2 AND status = 'PENDING' RETURNING *",
            [chargeId, branchId])).rows[0];
        if (r) await touch(c, branchId, 'orders', r.order_id, 'update');
        return r;
    });
    if (ch) await cancelAtProvider(ch).catch(() => {});
    return { ok: true, canceled: !!ch };
}

/**
 * ถามสถานะ charge หนึ่งตัวจาก Beam แล้วบันทึกผล
 * สำเร็จ → settlePaid (เข้าครัว / ปิดบิล) · หมดเวลา → จ่ายก่อนไป PAYMENT_TIMEOUT (แคชเชียร์ตรวจต่อ)
 * @returns {string} สถานะใหม่ของ charge
 */
/** บิลที่เงินจากผู้ให้บริการปิดให้เองได้ — นอกจากนี้ (ยกเลิกแล้ว / จ่ายทางอื่นแล้ว) ต้องให้คนตัดสิน */
const PAYABLE = ['ORDER_CONFIRMED', 'WAITING_CASH', 'WAITING_PAYMENT', 'PAYMENT_TIMEOUT', 'PAYMENT_REVIEW',
    'PAYMENT_FAILED', 'OPEN_TAB', 'BILL_REQUESTED'];

async function pollCharge(branchId, chargeId, p) {
    const ch = (await p.pool.query('SELECT * FROM payment_charge WHERE id = $1 AND branch_id = $2', [chargeId, branchId])).rows[0];
    // CANCELED/EXPIRED = เลิกรอในฝั่งเราเท่านั้น ลูกค้ายังอาจจ่ายสำเร็จได้ — poller ยังถามต่อ
    const dead = !!ch && ['CANCELED', 'EXPIRED'].includes(ch.status);
    if (!ch || (ch.status !== 'PENDING' && !dead) || !ch.provider_ref) return ch ? ch.status : null;

    let st;
    try {
        if (ch.channel === 'QR') st = beam.chargeState(await beam.getCharge(ch.provider_ref));
        else st = beam.boltState(await beam.getBoltIntent(ch.provider_ref));
        markOk();
    } catch (err) {
        markErr(err);
        if (dead) return ch.status;
        await p.pool.query('UPDATE payment_charge SET last_polled_at = now() WHERE id = $1', [ch.id]);
        return 'PENDING';
    }

    if (dead && st.status !== 'SUCCEEDED') {
        if (st.status === 'PENDING') {
            // สั่งยกเลิกที่เครื่อง Bolt ครั้งก่อนอาจไม่ถึง — สั่งซ้ำ หน้าจอเครื่องจะได้ไม่ค้างรับเงิน
            if (ch.channel === 'TERMINAL') await cancelAtProvider(ch).catch(() => {});
            await p.pool.query('UPDATE payment_charge SET last_polled_at = now() WHERE id = $1', [ch.id]);
        } else {
            // ผู้ให้บริการยืนยันแล้วว่าไม่มีเงินเข้า — เลิกถาม
            await p.pool.query(
                "UPDATE payment_charge SET status = 'FAILED', failure_code = $2, last_polled_at = now() WHERE id = $1 AND status = $3",
                [ch.id, 'PROVIDER_' + st.status, ch.status]);
        }
        return ch.status;
    }

    // ยังไม่จ่ายและเลยเวลา (+30 วินาทีเผื่อ Beam ช้า) → หมดอายุ · Bolt สั่งยกเลิกที่เครื่องด้วย
    const late = Date.now() > new Date(ch.expires_at).getTime() + 30000;
    if (st.status === 'PENDING' && late) {
        if (ch.channel === 'TERMINAL') await cancelAtProvider(ch).catch(() => {});
        st = { status: 'EXPIRED' };
    }
    if (st.status === 'PENDING') {
        await p.pool.query('UPDATE payment_charge SET last_polled_at = now() WHERE id = $1', [ch.id]);
        return 'PENDING';
    }

    const sys = { actorKind: 'SYSTEM', actorUserId: null, deviceId: ch.device_id, ip: null, user: null };
    await p.tx(async (c) => {
        // ล็อกบิลก่อน charge เสมอ (ลำดับเดียวกับ startCharge — กัน deadlock)
        const o = (await c.query('SELECT status, service_mode, total FROM cf_order WHERE id = $1 FOR UPDATE',
            [ch.order_id])).rows[0];
        // ล็อกแถว charge — poll สองรอบพร้อมกันต้องมีรอบเดียวที่บันทึกผล
        const cur = (await c.query("SELECT status FROM payment_charge WHERE id = $1 FOR UPDATE", [ch.id])).rows[0];
        // เงินเข้าแล้วบันทึกเสมอ แม้ระหว่างนี้ charge ถูกยกเลิก/หมดอายุไป
        if (cur.status === 'SUCCEEDED' || (cur.status !== 'PENDING' && st.status !== 'SUCCEEDED')) return;
        await c.query(
            `UPDATE payment_charge SET status = $2, method = $3, failure_code = $4, last_polled_at = now(),
                    settled_at = CASE WHEN $2 = 'SUCCEEDED' THEN now() ELSE NULL END WHERE id = $1`,
            [ch.id, st.status, st.status === 'SUCCEEDED' ? (st.method || 'QR') : null, st.failureCode || null]);
        if (st.status === 'SUCCEEDED') {
            const amountOk = Math.abs(Number(o.total) - Number(ch.amount)) < 0.005;
            if (PAYABLE.includes(o.status) && amountOk) {
                // Bolt สำเร็จแล้วได้ chargeId ของ Beam — ใช้ตอนคืนเงิน
                await settlePaid(c, branchId, ch.order_id, {
                    method: st.method || 'QR', provider: 'BEAM', ref: st.chargeId || ch.provider_ref, verifyMethod: 'GATEWAY',
                }, sys);
            } else {
                const why = PAYABLE.includes(o.status) ? 'AMOUNT_MISMATCH' : 'ORDER_' + o.status;
                await c.query('UPDATE payment_charge SET review_at = now(), review_reason = $2 WHERE id = $1', [ch.id, why]);
                await audit(c, branchId, {
                    eventType: 'PAYMENT_UNMATCHED', orderId: ch.order_id, actorKind: 'SYSTEM', actorUserId: null,
                    deviceId: ch.device_id, ip: null, reason: 'เงินเข้าแต่ปิดบิลเองไม่ได้ — ต้องตรวจและคืนเงิน',
                    payload: { chargeId: ch.id, amount: Number(ch.amount), total: Number(o.total), why },
                });
            }
        } else if (st.status === 'EXPIRED') {
            if (o.status === 'WAITING_PAYMENT') {
                await transition(c, branchId, ch.order_id, 'PAYMENT_TIMEOUT', { reason: 'QR/เครื่องรับบัตรหมดเวลา' }, sys);
            }
        }
        await touch(c, branchId, 'orders', ch.order_id, 'update');
    });
    return st.status;
}

/** คืนเงินที่ Beam ก่อนเปลี่ยนบิลเป็น REFUNDED — idempotency key ผูกกับ payment จึงกดซ้ำได้ */
async function refundIfBeam(c, branchId, orderId, reason) {
    const pay = (await c.query(
        // transition('REFUNDED') เพิ่งเปลี่ยน payment เป็น REFUNDED ในทรานแซกชันเดียวกัน — จึงหาทั้งสองสถานะ
        "SELECT * FROM payment WHERE order_id = $1 AND status IN ('PAID','REFUNDED') AND provider = 'BEAM' ORDER BY created_at DESC LIMIT 1",
        [orderId])).rows[0];
    if (!pay) return null;
    if (!pay.provider_ref) throw new ApiError(409, 'ไม่มีเลขอ้างอิงของ Beam — คืนเงินที่หน้า Beam Lighthouse แทน');
    try {
        const r = await beam.createRefund({ chargeId: pay.provider_ref, reason, idempotencyKey: 'refund-' + pay.id });
        markOk();
        return r.refundId || null;
    } catch (err) {
        markErr(err);
        throw new ApiError(err.kind === 'NETWORK' ? 503 : 409, 'Beam คืนเงินไม่สำเร็จ: ' + err.message);
    }
}

/** จับคู่เครื่อง Bolt ด้วยรหัส 6 หลักที่ขึ้นบนเครื่อง */
async function pairBolt(c, branchId, deviceId, pairingCode) {
    const d = (await c.query('SELECT id, kind FROM device WHERE id = $1 AND branch_id = $2', [deviceId, branchId])).rows[0];
    if (!d) throw new ApiError(404, 'ไม่พบอุปกรณ์');
    if (!/^\d{6}$/.test(String(pairingCode || ''))) throw new ApiError(400, 'รหัสจับคู่ต้องเป็นตัวเลข 6 หลักจากหน้าจอเครื่อง Bolt');
    let r;
    try { r = await beam.pairBolt(pairingCode, 'pair-' + deviceId + '-' + pairingCode); markOk(); }
    catch (err) { markErr(err); throw new ApiError(err.kind === 'NETWORK' ? 503 : 409, err.message); }
    await c.query('UPDATE device SET bolt_connection_id = $2 WHERE id = $1', [deviceId, r.id]);
    return { ok: true };
}
async function unpairBolt(c, branchId, deviceId) {
    const d = (await c.query('SELECT bolt_connection_id FROM device WHERE id = $1 AND branch_id = $2', [deviceId, branchId])).rows[0];
    if (!d) throw new ApiError(404, 'ไม่พบอุปกรณ์');
    if (d.bolt_connection_id) await beam.unpairBolt(d.bolt_connection_id).then(markOk).catch(markErr);
    await c.query('UPDATE device SET bolt_connection_id = NULL WHERE id = $1', [deviceId]);
    return { ok: true };
}

/** สถานะ charge ที่หน้าจอใช้ — ไม่มี idempotency key / ref ของ Beam */
function toCharge(r) {
    return { chargeId: r.id, orderId: r.order_id, channel: r.channel, status: r.status, amount: Number(r.amount),
             method: r.method, failureCode: r.failure_code, expiresAt: r.expires_at };
}

/** เงินที่เข้าแล้วแต่ยังไม่มีคนจัดการ */
async function unmatched(c, branchId) {
    const r = await c.query(
        `SELECT ch.id, ch.order_id, ch.amount, ch.channel, ch.provider_ref, ch.review_at, ch.review_reason,
                o.order_no, o.status AS order_status
           FROM payment_charge ch JOIN cf_order o ON o.id = ch.order_id
          WHERE ch.branch_id = $1 AND ch.review_at IS NOT NULL AND ch.review_resolved_at IS NULL
          ORDER BY ch.review_at`, [branchId]);
    return r.rows.map((x) => ({ chargeId: x.id, orderId: x.order_id, orderNo: x.order_no, orderStatus: x.order_status,
        amount: Number(x.amount), channel: x.channel, providerRef: x.provider_ref, at: x.review_at, reason: x.review_reason }));
}

/** ผู้จัดการบันทึกว่าจัดการเงินก้อนนั้นแล้ว (คืนที่ Beam Lighthouse ฯลฯ) — ระบบไม่คืนให้เอง */
async function resolveUnmatched(c, branchId, chargeId, note, ctx) {
    const text = String(note || '').trim().slice(0, 300);
    if (!text) throw new ApiError(400, 'ต้องระบุว่าจัดการเงินก้อนนี้อย่างไร');
    const r = (await c.query(
        `UPDATE payment_charge SET review_resolved_at = now(), review_resolved_by = $3, review_note = $4
          WHERE id = $1 AND branch_id = $2 AND review_at IS NOT NULL AND review_resolved_at IS NULL
          RETURNING order_id, amount`, [chargeId, branchId, ctx.actorUserId, text])).rows[0];
    if (!r) throw new ApiError(404, 'ไม่พบรายการที่รอจัดการ');
    await audit(c, branchId, {
        eventType: 'PAYMENT_UNMATCHED_RESOLVED', orderId: r.order_id, actorKind: ctx.actorKind,
        actorUserId: ctx.actorUserId, deviceId: ctx.deviceId, ip: ctx.ip, reason: text,
        payload: { chargeId, amount: Number(r.amount) },
    });
    await touch(c, branchId, 'orders', r.order_id, 'update');
    return { ok: true };
}

module.exports = {
    unmatched, resolveUnmatched,
    beamOnline, health, availableMethods, startCharge, cancelCharge, pollCharge, refundIfBeam,
    pairBolt, unpairBolt, toCharge, markOk, markErr,
};
