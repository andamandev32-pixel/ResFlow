/**
 * ResFlow — เส้นทางงานดูแลระบบ (ยกมาจาก cafeflow: server.js / admin.js / devices.js)
 * ══════════════════════════════════════════════════════════════════
 *   GET /api/version          เวอร์ชันหน้าเว็บ (ลายนิ้วมือจากเวลาแก้ไขไฟล์) — จอที่เปิดค้างถามเป็นระยะ ถ้าเปลี่ยน = โหลดใหม่เอง
 *                             ไม่ต้องล็อกอิน: บอกแค่ตัวเลข ไม่มีข้อมูลร้าน · คำนวณใหม่ไม่เกินทุก 5 วินาที
 *   GET /api/server-address   IP ของเครื่องเซิร์ฟเวอร์ในวง LAN (พนักงาน MENU_EDIT) — ใช้ตั้งเครื่องใหม่
 *   GET /api/backup/status    สำรองล่าสุดเมื่อไหร่ (พนักงาน SHIFT_CLOSE) — หน้าภาพรวมเตือนถ้านานเกินไป
 *
 * ชื่อไฟล์สำรองคือ resflow-*.dump (ops/backup.js · ops/backup.sh) · โฟลเดอร์ตาม RF_BACKUP_DIR
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ROOT } = require('../env');

let _ver = { at: 0, v: '' };
function webVersion() {
    if (Date.now() - _ver.at < 5000) return _ver.v;
    let n = 0, max = 0;
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) walk(p);
            else if (/\.(js|css|html)$/.test(e.name)) { n++; max = Math.max(max, fs.statSync(p).mtimeMs); }
        }
    };
    for (const d of ['app', 'shared', 'design-system-2']) {
        try { walk(path.join(ROOT, d)); } catch { /* ไม่มีโฟลเดอร์ก็ข้าม */ }
    }
    _ver = { at: Date.now(), v: Math.round(max).toString(36) + '-' + n };
    return _ver.v;
}

/** ตัดการ์ดเสมือน (WSL/Hyper-V/VirtualBox/VMware) และ 169.254.x (ไม่ได้ IP จากเราเตอร์) · วง 192.168 ขึ้นก่อน */
function lanAddresses(port) {
    const out = [];
    for (const [name, list] of Object.entries(os.networkInterfaces())) {
        if (/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|docker|vmnet/i.test(name)) continue;
        for (const a of list || []) {
            if (a.family !== 'IPv4' || a.internal || a.address.startsWith('169.254.')) continue;
            out.push({ adapter: name, ip: a.address, url: `http://${a.address}:${port}` });
        }
    }
    const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
    return out.sort((a, b) => rank(a.ip) - rank(b.ip));
}

function lastBackup() {
    const dir = process.env.RF_BACKUP_DIR || path.join(ROOT, 'backup');
    let last = null;
    try {
        for (const f of fs.readdirSync(dir)) {
            if (!/^resflow-.*\.dump$/.test(f)) continue;
            const t = fs.statSync(path.join(dir, f)).mtimeMs;
            if (!last || t > last.t) last = { t, file: f };
        }
    } catch { /* ยังไม่มีโฟลเดอร์ */ }
    return last;
}

function registerOps(app, deps) {
    const { context, requirePerm, handle } = deps.helpers;

    // ล้างของเก่า (session / change_log / outbox ที่ส่งแล้ว) ตอนเซิร์ฟเวอร์พร้อม + ทุก 6 ชม. — ดู db/maintenance.js
    if (deps.query && process.env.RF_MAINTENANCE !== '0') {
        app.addHook('onReady', async () => {
            require('../db/maintenance').startMaintenance(deps.query, app.log);
        });
    }

    app.get('/api/version', async (req, reply) => {
        reply.header('Cache-Control', 'no-store');
        return { version: webVersion() };
    });

    app.get('/api/server-address', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'MENU_EDIT');
        const port = parseInt(process.env.PORT || '8080', 10);
        return { port, addresses: lanAddresses(port) };
    }));

    app.get('/api/backup/status', handle(async (req) => {
        const ctx = await context(req);
        requirePerm(ctx, 'SHIFT_CLOSE');
        const last = lastBackup();
        return { lastAt: last ? new Date(last.t).toISOString() : null, file: last ? last.file : null };
    }));
}

module.exports = { registerOps, webVersion, lanAddresses };
