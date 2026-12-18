/**
 * ResFlow — เปิด/ปิดระบบส่วนกลาง (HQ) บนเครื่องเดียวกับสาขา
 *
 *   node ops\tools\start-hq.js          เปิด (เปิดอยู่แล้ว = รีสตาร์ท ได้โค้ดรุ่นใหม่)
 *   node ops\tools\start-hq.js --stop   ปิด
 *   node ops\tools\start-hq.js --prepare  เตรียมฐานและไลบรารีอย่างเดียว ไม่เปิด (ตัวติดตั้งใช้)
 *
 * ลำดับ: ฐานข้อมูล (สร้าง resflow_hq ถ้ายังไม่มี) → ไลบรารีของ hq\ (เมื่อ package-lock เปลี่ยน) → migrate
 *        → เปิดแบบซ่อนหน้าต่าง · log ลง logs\hq*.log · ผู้ใช้ HQ คนแรกสร้างด้วยตัวติดตั้ง (ดู docs/HQ.md)
 */
'use strict';
const fs = require('fs');
const crypto = require('crypto');
const path = require('path');
const http = require('http');
const { spawn, spawnSync } = require('child_process');
const { loadEnv } = require('../../api/src/env');
const { killPort } = require('./kill-port');
const { portBusy } = require('./start-api');

const ROOT = path.resolve(__dirname, '..', '..');
const HQ = path.join(ROOT, 'hq');
const LOGS = path.join(ROOT, 'logs');

loadEnv(path.join(ROOT, '.env'));
const PORT = parseInt(process.env.HQ_PORT || '8090', 10);
const WEB = String(process.env.HQ_WEB_PATH || '').replace(/^\/+|\/+$/g, '') || 'hq';

const run = (cmd, cwd) => spawnSync(cmd, { stdio: 'inherit', cwd, shell: true }).status === 0;   // คำสั่งคงที่ ไม่มีค่าจากผู้ใช้
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const healthy = () => new Promise((resolve) => {
    const req = http.get(`http://127.0.0.1:${PORT}/health`, { timeout: 3000 }, (res) => {
        res.resume();
        resolve(res.statusCode === 200);
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve(false));
});

/** สร้างฐานของ HQ ถ้ายังไม่มี — ฐานอยู่ใน container เดียวกับสาขา */
function ensureDatabase() {
    const db = process.env.HQ_PGDATABASE || 'resflow_hq';
    const user = process.env.PGUSER || 'resflow';
    if (!/^[a-z0-9_]+$/i.test(db) || !/^[a-z0-9_]+$/i.test(user)) return false;
    const psql = (sql) => spawnSync('docker', ['exec', 'resflow-db', 'psql', '-U', user, '-d', 'postgres', '-tAc', sql],
        { encoding: 'utf8', windowsHide: true });
    const found = psql(`SELECT 1 FROM pg_database WHERE datname = '${db}'`);
    if (found.status !== 0) return false;
    return found.stdout.trim() === '1' || psql(`CREATE DATABASE ${db}`).status === 0;
}

/** ลงไลบรารีเมื่อยังไม่มี หรือ package-lock เปลี่ยนหลังอัปเดต — เครื่องหมายแบบเดียวกับของ api\ */
function ensureLibs() {
    const nm = path.join(HQ, 'node_modules');
    const marker = path.join(nm, '.resflow-lock');
    const hash = crypto.createHash('sha256').update(fs.readFileSync(path.join(HQ, 'package-lock.json'))).digest('hex');
    const loads = () => spawnSync(process.execPath, ['-e', "require('pg'); require('fastify'); require('argon2')"], { cwd: HQ, stdio: 'ignore' }).status === 0;
    let old = '';
    try { old = fs.readFileSync(marker, 'utf8').trim(); } catch { /* ยังไม่เคยบันทึก */ }
    if (loads() && (!old || old === hash)) { fs.writeFileSync(marker, hash); return true; }
    run('npm ci --no-audit --no-fund', HQ);
    if (!loads()) return false;   // exit code ของ npm บน Windows เชื่อไม่ได้ — ลองโหลดจริง
    fs.writeFileSync(marker, hash);
    return true;
}

async function main() {
    if (process.argv.includes('--stop')) {
        console.log(killPort(PORT) ? 'ปิดระบบส่วนกลาง (HQ) แล้ว' : 'ระบบส่วนกลาง (HQ) ไม่ได้เปิดอยู่');
        return true;
    }
    if (!run('docker compose up -d --wait db', ROOT)) {
        console.log('!! เปิดฐานข้อมูลไม่สำเร็จ — Docker Desktop เปิดอยู่ไหม');
        return false;
    }
    // ปิดตัวเก่าก่อน — ระหว่างทำงานมันล็อกไฟล์ไลบรารีไว้ และยังเป็นโค้ดรุ่นเดิม
    if (portBusy(PORT)) { killPort(PORT); await sleep(3000); }
    if (!ensureLibs()) {
        console.log('!! ลงไลบรารีของ HQ ไม่สำเร็จ (ครั้งแรกต้องมีเน็ต)');
        return false;
    }
    if (!ensureDatabase() || !run('npm run migrate', HQ)) {
        console.log('!! เตรียมฐานของ HQ ไม่สำเร็จ — ดู docs\\HQ.md');
        return false;
    }
    if (process.argv.includes('--prepare')) return true;

    fs.mkdirSync(LOGS, { recursive: true });
    const fds = ['hq.log', 'hq.err.log'].map((name) => {
        const f = path.join(LOGS, name);
        try { if (fs.existsSync(f)) fs.renameSync(f, f.replace(/\.log$/, '.prev.log')); } catch { /* ไฟล์ถูกล็อก — เขียนต่อท้ายไป */ }
        return fs.openSync(f, 'a');
    });
    spawn(process.execPath, ['src\\server.js'], { cwd: HQ, detached: true, windowsHide: true, stdio: ['ignore', fds[0], fds[1]] }).unref();
    fds.forEach((fd) => fs.closeSync(fd));

    for (let t = Date.now() + 30000; Date.now() < t; await sleep(1000)) {
        if (await healthy()) {
            console.log(`\nเปิดระบบส่วนกลางแล้ว: http://localhost:${PORT}/${WEB}/`);
            return true;
        }
    }
    console.log('!! HQ ไม่ตอบ — ดู logs\\hq.err.log');
    return false;
}

main().then((ok) => process.exit(ok ? 0 : 1), (e) => { console.error(e.message); process.exit(1); });
