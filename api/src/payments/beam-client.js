/**
 * ResFlow — ตัวคุยกับ Beam payment gateway (docs.beamcheckout.com)
 * ══════════════════════════════════════════════════════════════════
 * จุดเดียวที่รู้จัก HTTP ของ Beam — ที่อื่นเรียกผ่านฟังก์ชันในไฟล์นี้เท่านั้น
 *
 *   RF_BEAM_ENV          playground (ค่าเริ่ม) | production
 *   RF_BEAM_BASE_URL     ทับ base URL (ชี้ตัวจำลอง api/test/fake-beam.js ตอนพัฒนา/ทดสอบ)
 *   RF_BEAM_MERCHANT_ID  RF_BEAM_API_KEY   — อยู่ใน .env เท่านั้น ห้ามลงฐาน/outbox/log
 *   RF_BEAM_WEBHOOK_KEY  คีย์ HMAC (base64) สำหรับตรวจ webhook ที่จะรับผ่านคลาวด์ใน P6
 *
 * จำนวนเงินของ Beam เป็น "สตางค์" (จำนวนเต็ม) — แปลงที่ toSatang/fromSatang เท่านั้น
 */
'use strict';
const crypto = require('crypto');

const BASE = {
    playground: 'https://playground.api.beamcheckout.com',
    production: 'https://api.beamcheckout.com',
};

class BeamError extends Error {
    /** @param {'NETWORK'|'AUTH'|'REJECTED'|'SERVER'|'CONFIG'} kind */
    constructor(kind, message, extra) {
        super(message);
        this.kind = kind;
        Object.assign(this, extra || {});
    }
}

/** บาท → สตางค์ — ปัดครั้งเดียวที่นี่ (0.1 + 0.2 ของ JS ห้ามหลุดไปถึง Beam) */
function toSatang(baht) {
    const n = Math.round(Number(baht) * 100);
    if (!Number.isInteger(n) || n <= 0) throw new BeamError('CONFIG', 'ยอดเงินไม่ถูกต้อง');
    return n;
}
function fromSatang(satang) { return Math.round(Number(satang)) / 100; }

function config() {
    const env = process.env.RF_BEAM_ENV === 'production' ? 'production' : 'playground';
    return {
        env,
        base: (process.env.RF_BEAM_BASE_URL || BASE[env]).replace(/\/+$/, ''),
        merchantId: process.env.RF_BEAM_MERCHANT_ID || '',
        apiKey: process.env.RF_BEAM_API_KEY || '',
    };
}
function configured() { const c = config(); return !!(c.merchantId && c.apiKey); }

/**
 * เรียก Beam หนึ่งครั้ง
 * POST/PATCH ต้องมี idempotencyKey เสมอ — retry ตอนเน็ตสะดุดต้องไม่กลายเป็นเก็บเงินสองรอบ
 */
async function call(method, path, body, idempotencyKey) {
    const cfg = config();
    if (!cfg.merchantId || !cfg.apiKey) throw new BeamError('CONFIG', 'ยังไม่ได้ตั้งค่าบัญชี Beam ของร้าน');
    if ((method === 'POST' || method === 'PATCH') && !idempotencyKey) {
        throw new BeamError('CONFIG', 'เรียก Beam แบบเขียนต้องมี idempotency key');
    }
    const headers = {
        authorization: 'Basic ' + Buffer.from(cfg.merchantId + ':' + cfg.apiKey).toString('base64'),
        accept: 'application/json',
    };
    if (body) headers['content-type'] = 'application/json';
    if (idempotencyKey) headers['x-beam-idempotency-key'] = idempotencyKey;

    let res;
    try {
        res = await fetch(cfg.base + path, {
            method, headers, body: body ? JSON.stringify(body) : undefined,
            signal: AbortSignal.timeout(8000),
        });
    } catch (err) {
        throw new BeamError('NETWORK', 'ติดต่อ Beam ไม่ได้ — ตรวจอินเทอร์เน็ตของร้าน', { cause: err.message });
    }
    let data = null;
    try { data = await res.json(); } catch { /* บาง endpoint ไม่มี body */ }
    if (res.ok) return data;

    const code = data && (data.errorCode || data.code || (data.error && data.error.errorCode));
    if (res.status === 401 || res.status === 403) {
        throw new BeamError('AUTH', 'Beam ไม่รับรหัสของร้าน — ตรวจ RF_BEAM_MERCHANT_ID / RF_BEAM_API_KEY', { status: res.status, code });
    }
    if (res.status >= 500 || res.status === 429) {
        throw new BeamError('SERVER', 'Beam ไม่พร้อมให้บริการชั่วคราว', { status: res.status, code });
    }
    throw new BeamError('REJECTED', (data && (data.message || (data.error && data.error.message))) || 'Beam ปฏิเสธคำขอ',
        { status: res.status, code });
}

/* ── Charges: QR พร้อมเพย์ ── */
function createQrCharge({ amount, referenceId, expiresAt, idempotencyKey }) {
    return call('POST', '/api/v1/charges', {
        amount: toSatang(amount),
        currency: 'THB',
        referenceId,
        paymentMethod: {
            paymentMethodType: 'QR_PROMPT_PAY',
            qrPromptPay: { expiryTime: new Date(expiresAt).toISOString() },
        },
    }, idempotencyKey);
}
function getCharge(chargeId) { return call('GET', '/api/v1/charges/' + encodeURIComponent(chargeId)); }

/* ── Bolt: เครื่องรับบัตร/QR หน้าร้าน ── */
function pairBolt(pairingCode, idempotencyKey) {
    return call('POST', '/api/v1/bolt-connections', { pairingCode: String(pairingCode) }, idempotencyKey);
}
function unpairBolt(boltConnectionId) {
    return call('DELETE', '/api/v1/bolt-connections/' + encodeURIComponent(boltConnectionId));
}
function createBoltIntent({ amount, boltConnectionId, referenceId, expirySec, paymentMethodType, idempotencyKey, note }) {
    const sec = Math.max(90, Math.min(600, Math.round(expirySec || 120)));   // Beam รับ 90–600 วินาที
    const pm = paymentMethodType || 'CARD';
    return call('POST', '/api/v1/bolt-intents', {
        amount: toSatang(amount), currency: 'THB', boltConnectionId, referenceId,
        expiryDurationInSec: sec, mode: { type: 'PAIRING' }, internalNote: note || undefined,
        paymentMethod: pm === 'QR_PROMPT_PAY' ? { paymentMethodType: pm, qrPromptPay: {} } : { paymentMethodType: pm },
    }, idempotencyKey);
}
function getBoltIntent(id) { return call('GET', '/api/v1/bolt-intents/' + encodeURIComponent(id)); }
function cancelBoltIntent(id, idempotencyKey) {
    return call('PATCH', '/api/v1/bolt-intents/' + encodeURIComponent(id) + '/cancel', {}, idempotencyKey);
}

/* ── Refunds ── */
function createRefund({ chargeId, amount, reason, idempotencyKey }) {
    return call('POST', '/api/v1/refunds', {
        chargeId, amount: amount != null ? toSatang(amount) : undefined, reason: reason ? String(reason).slice(0, 500) : undefined,
    }, idempotencyKey);
}

/* ══════════════════════════════════════════════════════════════════
   แปลงผลของ Beam → สถานะ charge ของเรา (PENDING / SUCCEEDED / FAILED / EXPIRED / CANCELED)
   ══════════════════════════════════════════════════════════════════ */
const METHOD_OF = {
    QR_PROMPT_PAY: 'QR', CARD: 'CARD', CARD_INSTALLMENTS: 'CARD', ALIPAY: 'EWALLET', ALIPAY_PLUS: 'EWALLET',
    LINE_PAY: 'EWALLET', SHOPEE_PAY: 'EWALLET', TRUE_MONEY: 'EWALLET', WECHAT_PAY: 'EWALLET', SPAY_LATER: 'EWALLET',
};
function methodOf(paymentMethodType) { return METHOD_OF[paymentMethodType] || 'QR'; }

function chargeState(ch) {
    const s = ch && ch.status;
    if (s === 'SUCCEEDED') return { status: 'SUCCEEDED' };
    if (s === 'FAILED') return { status: 'FAILED', failureCode: ch.failureCode || null };
    return { status: 'PENDING' };
}
function boltState(bi) {
    const r = bi && bi.result;
    if (!r) return { status: 'PENDING' };
    const code = typeof r === 'string' ? r : (r.code || r.status || r.resultCode);
    if (code === 'CH_SUCCEEDED') {
        const pmt = (bi.paymentMethod && bi.paymentMethod.paymentMethodType) || (r.paymentMethodType) || 'CARD';
        return { status: 'SUCCEEDED', method: methodOf(pmt), chargeId: (r.chargeId || bi.chargeId || null) };
    }
    if (code === 'BI_EXPIRED') return { status: 'EXPIRED' };
    if (code === 'BI_CANCELED') return { status: 'CANCELED' };
    return { status: 'FAILED', failureCode: code || 'UNKNOWN' };
}

/**
 * ตรวจลายเซ็น webhook — HMAC-SHA256 ของ raw body ด้วยคีย์ที่ถอด base64 แล้ว เทียบกับ X-Beam-Signature (base64)
 * ต้องใช้ byte ดิบของ body ตามที่รับมา ห้าม parse แล้ว stringify ใหม่
 */
function verifyWebhook(rawBody, signature, base64Key) {
    if (!rawBody || !signature || !base64Key) return false;
    const mac = crypto.createHmac('sha256', Buffer.from(base64Key, 'base64')).update(rawBody).digest();
    let sig;
    try { sig = Buffer.from(String(signature), 'base64'); } catch { return false; }
    return sig.length === mac.length && crypto.timingSafeEqual(sig, mac);
}

module.exports = {
    BeamError, config, configured, toSatang, fromSatang,
    createQrCharge, getCharge, pairBolt, unpairBolt, createBoltIntent, getBoltIntent, cancelBoltIntent,
    createRefund, chargeState, boltState, methodOf, verifyWebhook,
};
