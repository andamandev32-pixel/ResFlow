/**
 * ResFlow — ถามสถานะการจ่ายจาก Beam เป็นระยะ (เครื่องสาขาเป็นฝ่ายถาม)
 * ══════════════════════════════════════════════════════════════════
 * ทำไมไม่รอ webhook: เครื่องแม่ข่ายอยู่หลัง NAT ของห้าง รับการเชื่อมต่อจากข้างนอกไม่ได้
 * (หลัก "สาขาเชื่อมออกเสมอ") · webhook จะมาทางคลาวด์ใน P6 แล้วไปจบที่ settlePaid ตัวเดียวกัน
 *
 * ทุก 2.5 วินาที: charge ที่ PENDING และมี ref แล้ว → pollCharge ทีละตัว (เรียงตามอายุ)
 * ตามด้วย charge ที่ยกเลิก/หมดอายุฝั่งเราแล้ว (ลูกค้ายังอาจจ่ายสำเร็จ) — ถามทุก 30 วินาที 24 ชั่วโมงหลังหมดอายุ
 * ตัวหนึ่งพังต้องไม่พาตัวอื่นค้าง
 * ผลสำเร็จ/ล้มของทุกการเรียกถูกจดใน payments/index.js (health) → ใช้ตัดสินว่าจะโชว์ปุ่ม Beam หรือ QR สำรอง
 * รอบที่ยังไม่จบ ไม่เริ่มรอบใหม่ซ้อน
 */
'use strict';
const { pollCharge } = require('./index');

function startPaymentPoller(deps, getBranchId, { publish, intervalMs = 2500, onError } = {}) {
    let busy = false;
    const tick = async () => {
        if (busy) return;
        const branchId = getBranchId();
        if (!branchId) return;
        busy = true;
        try {
            const rows = (await deps.pool.query(
                `SELECT id, order_id FROM payment_charge
                  WHERE branch_id = $1 AND status = 'PENDING' AND provider = 'BEAM' AND provider_ref IS NOT NULL
                  ORDER BY created_at LIMIT 50`, [branchId])).rows;
            const late = (await deps.pool.query(
                `SELECT id, order_id FROM payment_charge
                  WHERE branch_id = $1 AND status IN ('CANCELED','EXPIRED') AND provider = 'BEAM' AND provider_ref IS NOT NULL
                    AND (last_polled_at IS NULL OR last_polled_at < now() - interval '30 seconds')
                    AND (expires_at > now() - interval '24 hours' OR last_polled_at IS NULL
                         OR last_polled_at < expires_at + interval '2 minutes')
                  ORDER BY random() LIMIT 5`, [branchId])).rows;
            for (const r of rows.concat(late)) {
                try {
                    const st = await pollCharge(branchId, r.id, deps);
                    if (st && st !== 'PENDING' && publish) {
                        publish(branchId, { entity: 'orders', op: 'update', id: r.order_id });
                        publish(branchId, { entity: 'charges', op: 'update', id: r.id });
                    }
                } catch (err) {
                    if (onError) onError(err);
                }
            }
        } catch (err) {
            if (onError) onError(err);
        } finally {
            busy = false;
        }
    };
    const timer = setInterval(tick, intervalMs);
    timer.unref && timer.unref();
    return { stop: () => clearInterval(timer), tick };
}

module.exports = { startPaymentPoller };
