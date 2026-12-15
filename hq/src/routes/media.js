/**
 * ResFlow HQ — รูปสินค้าของเมนูกลาง
 *   POST /api/hq/media { data: base64 }   หน้า HQ อัปโหลด (ย่อที่เบราว์เซอร์แล้ว) → { url: '/media/products/<ชื่อ>' }
 *   GET  /media/products/:name            เปิดสาธารณะ: สาขาดาวน์โหลดไปเก็บ · มือถือลูกค้าที่เปิดผ่านคลาวด์ใช้ตรง
 * url รูปแบบเดียวกับรูปที่สาขาอัปเอง — หน้าจอของสาขาไม่ต้องรู้ว่ารูปมาจากไหน
 */
'use strict';
const crypto = require('crypto');
const { ApiError, handle } = require('../lib');
const { requireUser } = require('./auth');

const MAX_BYTES = 600 * 1024;
const NAME = /^[a-f0-9]{32}\.(webp|jpg|png)$/;
const TYPES = { webp: 'image/webp', jpg: 'image/jpeg', png: 'image/png' };

/** ชนิดไฟล์จากเนื้อไฟล์ ไม่เชื่อสิ่งที่ client บอก */
function extOf(b) {
    if (b.length > 3 && b[0] === 0xFF && b[1] === 0xD8 && b[2] === 0xFF) return 'jpg';
    if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) return 'png';
    if (b.length > 12 && b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP') return 'webp';
    return null;
}

function registerMedia(app, ctx) {
    const { db } = ctx;

    app.post('/api/hq/media', handle(async (req) => {
        await requireUser(db, req, ['OWNER', 'ADMIN']);
        const data = Buffer.from(String((req.body || {}).data || ''), 'base64');
        if (!data.length) throw new ApiError(400, 'ไฟล์ว่าง');
        if (data.length > MAX_BYTES) throw new ApiError(413, 'รูปใหญ่เกินไปหลังย่อ');
        const ext = extOf(data);
        if (!ext) throw new ApiError(415, 'รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP');
        const name = crypto.createHash('sha256').update(data).digest('hex').slice(0, 32) + '.' + ext;
        await db.query('INSERT INTO hq_media (name, data) VALUES ($1, $2) ON CONFLICT (name) DO NOTHING', [name, data]);
        return { url: '/media/products/' + name };
    }));

    app.get('/media/products/:name', handle(async (req, reply) => {
        const name = req.params.name;
        const row = NAME.test(name) && (await db.query('SELECT data FROM hq_media WHERE name = $1', [name])).rows[0];
        if (!row) throw new ApiError(404, 'ไม่พบรูป');
        // ชื่อไฟล์เป็น hash ของเนื้อ — เนื้อไม่มีวันเปลี่ยน
        reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        return reply.type(TYPES[name.split('.')[1]]).send(row.data);
    }));
}

module.exports = { registerMedia };
