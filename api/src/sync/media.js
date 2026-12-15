/**
 * ResFlow — เก็บรูปของเมนูกลางไว้ในเครื่องสาขา
 * ร้านต้องเห็นรูปแม้เน็ตหลุด จึงดาวน์โหลดมาที่ data/media/products แทนการชี้ไปคลาวด์
 * พลาดรูปไหนไม่ขวางเมนู/ราคา — รอบดึงถัดไปลองใหม่เอง
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { ROOT } = require('../env');
const { mediaDir } = require('../routes/media');

const URL_RE = /^\/media\/products\/([a-f0-9]{32})\.(webp|jpg|png)$/;
const MAX_BYTES = 1024 * 1024;

/** @param {string[]} urls image_url ของสินค้า · คืนจำนวนรูปที่โหลดได้ใหม่ */
async function fetchImages(node, urls, root) {
    const dir = mediaDir(root || ROOT);
    let got = 0;
    for (const url of new Set(urls)) {
        const m = URL_RE.exec(url || '');
        if (!m) continue;                                  // ลิงก์ภายนอก/รูปที่มากับแอป — ไม่ต้องโหลด
        const dest = path.join(dir, m[1] + '.' + m[2]);
        if (fs.existsSync(dest)) continue;
        try {
            const res = await fetch(node.hq_url.replace(/\/+$/, '') + url, { signal: AbortSignal.timeout(15000) });
            if (!res.ok) continue;
            const data = Buffer.from(await res.arrayBuffer());
            // ชื่อไฟล์คือ hash ของเนื้อ — ไม่ตรง = โหลดมาไม่ครบหรือไม่ใช่รูปที่ขอ
            if (data.length > MAX_BYTES || crypto.createHash('sha256').update(data).digest('hex').slice(0, 32) !== m[1]) continue;
            fs.writeFileSync(dest + '.part', data);
            fs.renameSync(dest + '.part', dest);
            got++;
        } catch { /* เน็ตหลุด — รอบหน้า */ }
    }
    return got;
}

module.exports = { fetchImages };
