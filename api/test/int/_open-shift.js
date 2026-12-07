'use strict';
const crypto = require('crypto');

/**
 * ออเดอร์ใหม่ต้องมีรอบขายเปิดอยู่ — เปิดรอบทดสอบถ้าฐานยังไม่มี
 * คืนฟังก์ชันปิดรอบนั้น (เทสต์ที่ commit จริงต้องเรียก ไม่งั้นฐานจะดูเหมือนร้านเปิดอยู่)
 */
module.exports = async function openShift(db) {
    const node = (await db.query('SELECT branch_id FROM rf_node')).rows[0].branch_id;
    const has = await db.query("SELECT 1 FROM shift WHERE branch_id = $1 AND status = 'OPEN'", [node]);
    if (has.rows.length) return async () => {};
    const id = 'SH-TEST-' + crypto.randomBytes(4).toString('hex');
    await db.query(
        `INSERT INTO shift (id, branch_id, business_date, opened_at, opened_by, opening_cash, status)
         VALUES ($1,$2,current_date,now(),'U-3',0,'OPEN')`, [id, node]);
    return async () => {
        await db.query("UPDATE shift SET status = 'CLOSED', closed_at = now() WHERE id = $1", [id]);
    };
};
