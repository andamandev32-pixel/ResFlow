/**
 * ResFlow — ปิดโปรแกรมที่ฟังพอร์ตอยู่:  node ops\tools\kill-port.js 8080
 *
 * ใช้ netstat + taskkill ไม่ใช้ Get-NetTCPConnection — บางเครื่อง PowerShell ล่มตอนโหลดโมดูลเครือข่าย
 * (AccessViolationException ใน Cmdletization.ScriptWriter) ทำให้รีสตาร์ทแล้ว API ตัวเก่าไม่ถูกปิด
 */
'use strict';
const { spawnSync } = require('child_process');

function killPort(port) {
    const out = spawnSync('netstat', ['-ano'], { encoding: 'utf8', windowsHide: true }).stdout || '';
    const pids = new Set();
    for (const line of out.split(/\r?\n/)) {
        const [proto, local, foreign, , pid] = line.trim().split(/\s+/);
        // ดูปลายทาง :0 แทนคำว่า LISTENING — บาง Windows แปลคำนี้เป็นภาษาเครื่อง
        if (proto === 'TCP' && local.endsWith(':' + port) && foreign.endsWith(':0') && pid !== '0') pids.add(pid);
    }
    for (const pid of pids) spawnSync('taskkill', ['/f', '/pid', pid], { stdio: 'ignore', windowsHide: true });
    return pids.size;
}

if (require.main === module) killPort(Number(process.argv[2]));

module.exports = { killPort };
