/**
 * ResFlow — เปิด API (พอร์ต 8080) ตรง ๆ แบบซ่อนหน้าต่าง:  node ops\tools\start-api.js
 *
 * ใช้ตอนรีสตาร์ท/อัปเดต แทนการสั่ง Task "ResFlow" อย่างเดียว:
 * run-resflow.ps1 ถือ mutex ไว้จนเปิดตัวอ่านสลิปเสร็จ — ตัวอ่านสลิปพังทีลองซ้ำได้ ~13 นาที
 * ระหว่างนั้น schtasks /Run ถูกเมิน (IgnoreNew) หรือสคริปต์รอบใหม่ออกทันที (mutex)
 * → ปิด API ไปแล้วไม่มีใครเปิดคืน (เจอ 10/12/2569: เมนูข้อ 7 อัปเดต "API ไม่กลับมา")
 *
 * ทำเหมือนขั้น "3. API" ใน run-resflow.ps1: node src\server.js ใน api\ · log ลง logs\api.log / api.err.log
 * (เก็บรอบก่อนเป็น .prev.log) · พอร์ตไม่ว่างอยู่แล้ว = ไม่ทำอะไร
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const LOGS = path.join(ROOT, 'logs');

function portBusy(port) {
    const out = spawnSync('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true }).stdout || '';
    return out.split(/\r?\n/).some((line) => {
        const [proto, local, foreign] = line.trim().split(/\s+/);
        return proto === 'TCP' && local && local.endsWith(':' + port) && foreign && foreign.endsWith(':0');
    });
}

function log(msg) {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    const ts = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
    try { fs.appendFileSync(path.join(LOGS, 'start.log'), `${ts}  ${msg}\n`, 'utf8'); } catch { /* log ไม่ได้ไม่เป็นไร */ }
}

/** โปรแกรมอื่นที่แย่งพอร์ต 8080 อยู่ (PID) · null = ว่าง หรือเป็น ResFlow เอง */
function foreignOwner() {
    const { listeners, isResflow } = require('./kill-port');
    const pids = listeners(8080);
    return pids.length && !pids.some((pid) => isResflow(8080, pid)) ? pids[0] : null;
}

/** คืน true ถ้าสั่งเปิดใหม่ · false ถ้าพอร์ตมีคนฟังอยู่แล้ว */
function startApi() {
    if (portBusy(8080)) {
        const pid = foreignOwner();
        if (pid) {
            const msg = `พอร์ต 8080 ถูกโปรแกรมอื่นใช้อยู่ (PID ${pid}) — ResFlow เปิดไม่ได้ ปิดโปรแกรมนั้นก่อน`;
            console.log(msg);
            log('API: ' + msg);
        }
        return false;
    }
    fs.mkdirSync(LOGS, { recursive: true });
    const fds = ['api.log', 'api.err.log'].map((name) => {
        const f = path.join(LOGS, name);
        try { if (fs.existsSync(f)) fs.renameSync(f, f.replace(/\.log$/, '.prev.log')); } catch { /* ไฟล์ถูกล็อก — เขียนต่อท้ายไป */ }
        return fs.openSync(f, 'a');
    });
    const child = spawn(process.execPath, ['src\\server.js'], {
        cwd: path.join(ROOT, 'api'),
        detached: true,
        windowsHide: true,
        stdio: ['ignore', fds[0], fds[1]],
    });
    child.unref();
    fds.forEach((fd) => fs.closeSync(fd));
    log('API: เปิดตรงจาก start-api.js (รีสตาร์ท/อัปเดต)');
    return true;
}

if (require.main === module) {
    if (startApi()) console.log('Starting ResFlow API...');
    else if (foreignOwner()) process.exitCode = 1;
    else console.log('ResFlow API is already running (port 8080).');
}

module.exports = { startApi, portBusy };
