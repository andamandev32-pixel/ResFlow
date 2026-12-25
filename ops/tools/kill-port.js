/**
 * ResFlow — ปิดโปรแกรมที่ฟังพอร์ตอยู่:  node ops\tools\kill-port.js 8080
 *
 * ใช้ netstat + taskkill ไม่ใช้ Get-NetTCPConnection — บางเครื่อง PowerShell ล่มตอนโหลดโมดูลเครือข่าย
 * (AccessViolationException ใน Cmdletization.ScriptWriter) ทำให้รีสตาร์ทแล้ว API ตัวเก่าไม่ถูกปิด
 *
 * พอร์ต API (8080) อาจเป็นโปรแกรมอื่นของเครื่องนั้น — ปิดเฉพาะเมื่อยืนยันได้ว่าเป็น ResFlow
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const API_PORT = 8080;

function listeners(port) {
    const out = spawnSync('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true }).stdout || '';
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
        const [proto, local, foreign, , pid] = line.trim().split(/\s+/);
        // ดูปลายทาง :0 แทนคำว่า LISTENING — บาง Windows แปลคำนี้เป็นภาษาเครื่อง
        if (proto === 'TCP' && local.endsWith(':' + port) && foreign.endsWith(':0') && pid !== '0') pids.add(pid);
    }
    return [...pids];
}

/** PID ตรงกับที่ API จดไว้ หรือพอร์ตตอบไฟล์ของ ResFlow (ตัวที่รันมาก่อนมีไฟล์ pid) */
function isResflow(port, pid) {
    try {
        if (fs.readFileSync(path.join(__dirname, '..', '..', 'logs', `api-${port}.pid`), 'utf8').trim() === pid) return true;
    } catch { /* ไม่มีไฟล์ */ }
    const probe = `fetch('http://127.0.0.1:${Number(port)}/shared/rf-i18n.js',{signal:AbortSignal.timeout(3000)})` +
        `.then(async (r) => process.exit(r.ok && /RF/.test(await r.text()) ? 0 : 1), () => process.exit(1))`;
    return spawnSync(process.execPath, ['-e', probe], { windowsHide: true, timeout: 8000 }).status === 0;
}

function killPort(port) {
    let pids = listeners(port);
    if (port === API_PORT) {
        pids = pids.filter((pid) => {
            if (isResflow(port, pid)) return true;
            console.log(`พอร์ต ${port} ถูกโปรแกรมอื่นใช้อยู่ (PID ${pid}) — ไม่ปิดให้ ตรวจว่าเป็นโปรแกรมอะไรก่อน`);
            return false;
        });
    }
    for (const pid of pids) spawnSync('taskkill', ['/f', '/pid', pid], { stdio: 'ignore', windowsHide: true });
    return pids.length;
}

if (require.main === module) killPort(Number(process.argv[2]));

module.exports = { killPort, listeners, isResflow };
