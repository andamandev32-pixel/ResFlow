#!/usr/bin/env node
/**
 * ResFlow — ตัวพิมพ์บัตรคิวบนเครื่องตู้คีออสก์ (พิมพ์เงียบ ไม่ผ่านเบราว์เซอร์)
 * ══════════════════════════════════════════════════════════════════
 * หน้าตู้ส่ง byte ESC/POS (ที่เซิร์ฟเวอร์สร้างไว้แล้ว) มาที่ http://127.0.0.1:9101/print
 * โปรแกรมนี้ส่งต่อเข้าเครื่องพิมพ์ USB ที่เสียบกับตู้ผ่าน print spooler แบบ RAW (api/src/print/usb.js)
 * ไม่มีหน้าต่าง preview เพราะไม่ผ่านเบราว์เซอร์ · ไม่ได้เปิดอยู่ → หน้าตู้ถอยไปพิมพ์ผ่านเบราว์เซอร์เอง
 *
 *   node agent.js            เปิดรอรับงาน
 *   node agent.js --list     แสดงชื่อเครื่องพิมพ์ที่เครื่องนี้เห็น (เอาไปใส่ printer.txt)
 *
 * ตั้งค่า (env หรือไฟล์):
 *   printer.txt             บรรทัดแรก = ชื่อเครื่องพิมพ์ใน Windows (หรือ env RF_KIOSK_PRINTER)
 *   RF_AGENT_ORIGINS        origin ของเซิร์ฟเวอร์ร้านที่ยอมให้สั่งพิมพ์ คั่นด้วย , (เช่น http://192.168.1.106:8080)
 *   RF_AGENT_PORT           พอร์ต (ค่าเริ่ม 9101)
 *
 * ความปลอดภัย: ฟังที่ 127.0.0.1 เท่านั้น และรับเฉพาะคำขอที่ Origin ตรงรายการ — เว็บอื่นในเครื่องตู้สั่งพิมพ์ไม่ได้
 */
'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const { sendUsb, listUsbPrinters } = require(path.join(__dirname, '..', '..', 'api', 'src', 'print', 'usb.js'));

const PORT = Number(process.env.RF_AGENT_PORT) || 9101;
const MAX_BODY = 2 * 1024 * 1024;
const ORIGINS = String(process.env.RF_AGENT_ORIGINS || '')
    .split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);

function printerName() {
    if (process.env.RF_KIOSK_PRINTER) return process.env.RF_KIOSK_PRINTER.trim();
    try {
        return fs.readFileSync(path.join(__dirname, 'printer.txt'), 'utf8').split(/\r?\n/)[0].replace(/^﻿/, '').trim();
    } catch { return ''; }
}

function reply(res, code, body, origin) {
    const h = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
    if (origin) {
        h['Access-Control-Allow-Origin'] = origin;
        h['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS';
        h['Access-Control-Allow-Headers'] = 'Content-Type';
        h['Access-Control-Allow-Private-Network'] = 'true';   // Chrome ถามเมื่อหน้าจาก IP ในวงแลนเรียก localhost
        h['Access-Control-Max-Age'] = '600';
        h['Vary'] = 'Origin';
    }
    res.writeHead(code, h);
    res.end(JSON.stringify(body));
}

const server = http.createServer((req, res) => {
    const origin = String(req.headers.origin || '').replace(/\/+$/, '');
    const allowed = ORIGINS.includes(origin);
    // คำขอที่ไม่มี Origin (เช่น curl จากเครื่องนี้เอง) ใช้ตรวจสุขภาพได้ แต่สั่งพิมพ์ไม่ได้
    if (origin && !allowed) {
        console.warn('[kiosk-printer] ปฏิเสธ origin ' + origin + ' · ที่อนุญาต: ' + (ORIGINS.join(', ') || '(ว่าง)'));
        return reply(res, 403, { ok: false, error: 'origin ไม่ได้รับอนุญาต' });
    }
    const cors = allowed ? origin : null;

    if (req.method === 'OPTIONS') return reply(res, 204, {}, cors);
    if (req.method === 'GET' && req.url === '/health') {
        return reply(res, 200, { ok: true, printer: printerName() || null }, cors);
    }
    if (req.method !== 'POST' || req.url !== '/print') return reply(res, 404, { ok: false }, cors);
    if (!allowed) return reply(res, 403, { ok: false, error: 'ต้องมี Origin ของเซิร์ฟเวอร์ร้าน' });

    const name = printerName();
    if (!name) return reply(res, 503, { ok: false, error: 'ยังไม่ได้ตั้งชื่อเครื่องพิมพ์ (printer.txt)' }, cors);

    let size = 0; const chunks = [];
    req.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { reply(res, 413, { ok: false, error: 'ข้อมูลใหญ่เกินไป' }, cors); req.destroy(); return; }
        chunks.push(c);
    });
    req.on('end', async () => {
        if (size > MAX_BODY) return;
        try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            const buf = Buffer.from(String(body.data || ''), 'base64');
            if (!buf.length) return reply(res, 400, { ok: false, error: 'ไม่มีข้อมูลพิมพ์' }, cors);
            await sendUsb(name, buf);
            console.log('[kiosk-printer] พิมพ์แล้ว ' + buf.length + ' byte');
            reply(res, 200, { ok: true, bytes: buf.length }, cors);
        } catch (err) {
            console.error('[kiosk-printer]', err.message);
            reply(res, 500, { ok: false, error: err.message }, cors);
        }
    });
});

if (process.argv.includes('--list')) {
    listUsbPrinters().then((l) => {
        l.forEach((p) => console.log(p.label));
        if (!l.length) console.log('(ไม่พบเครื่องพิมพ์)');
    }).catch((e) => { console.error(e.message); process.exit(1); });
} else {
    server.on('error', (err) => {
        // เปิดซ้ำ (เช่น เปิดตู้หลายรอบ) ไม่ใช่เรื่องผิดปกติ — ตัวเดิมยังทำงานอยู่
        if (err.code === 'EADDRINUSE') { console.log('[kiosk-printer] พอร์ต ' + PORT + ' ถูกใช้อยู่แล้ว — ตัวเดิมยังทำงาน'); process.exit(0); }
        console.error(err); process.exit(1);
    });
    server.listen(PORT, '127.0.0.1', () => {
        console.log('[kiosk-printer] พร้อมที่ http://127.0.0.1:' + PORT + ' · เครื่องพิมพ์: ' + (printerName() || '(ยังไม่ตั้ง)'));
        if (!ORIGINS.length) console.warn('[kiosk-printer] ยังไม่ได้ตั้ง RF_AGENT_ORIGINS — จะไม่รับงานจากหน้าตู้');
    });
}
