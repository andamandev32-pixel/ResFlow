/**
 * ResFlow — ตรวจลายเซ็น webhook ของ Beam (ใช้ทั้งสาขาและ HQ)
 * X-Beam-Signature = base64( HMAC-SHA256( raw body, key ที่ Beam ให้มาเป็น base64 ) )
 * ต้องใช้ raw body ตัวอักษรต่อตัวอักษร — parse แล้ว stringify ใหม่ลายเซ็นจะไม่ตรง
 *
 * ⚠️ Node เท่านั้น (ใช้ crypto) — อยู่ใน shared/ เพื่อให้สองฝั่งใช้ตัวเดียวกัน ไม่ได้มีไว้ให้หน้าเว็บโหลด
 */
'use strict';
const crypto = require('crypto');

function verifyWebhook(rawBody, signature, base64Key) {
    if (!rawBody || !signature || !base64Key) return false;
    const mac = crypto.createHmac('sha256', Buffer.from(base64Key, 'base64')).update(rawBody).digest();
    let sig;
    try { sig = Buffer.from(String(signature), 'base64'); } catch { return false; }
    return sig.length === mac.length && crypto.timingSafeEqual(sig, mac);
}

/** สำหรับเทสต์และตัวจำลอง Beam */
function signWebhook(rawBody, base64Key) {
    return crypto.createHmac('sha256', Buffer.from(base64Key, 'base64')).update(rawBody).digest('base64');
}

module.exports = { verifyWebhook, signWebhook };
