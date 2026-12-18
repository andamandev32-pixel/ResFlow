/**
 * ResFlow — ตั้งค่าเครื่องหลักของร้านให้พร้อมขาย (ส่วนที่ 2 ของโหมดติดตั้งใน ops\resflow.bat)
 *
 *   node ops\tools\setup-shop.js          ต้องรันแบบ admin (ไฟร์วอลล์)
 *   --role=branch|both|hq   สาขา · สาขา + ส่วนกลาง · ส่วนกลางอย่างเดียว (resflow.bat ถามแล้วส่งมา)
 *
 * กดซ้ำได้เสมอ — ทุกขั้นตรวจก่อน ทำแล้วข้าม · ล้มตรงไหน แก้แล้วกดไฟล์ติดตั้งอีกครั้งจะทำต่อจากตรงนั้น
 * ไม่ seed ทับร้านที่มีเมนูแล้ว · ไม่แตะข้อมูลออเดอร์
 *
 * ขั้นตอนเหมือน INSTALL.md ข้อ 2 (ทำมือ: ภาคผนวก ก) · log: logs\install.log
 * ไม่เพิ่ม exclusion ให้แอนตี้ไวรัสเอง — สคริปต์ที่ทำแบบนั้นคือพฤติกรรมมัลแวร์ที่แอนตี้ไวรัสจับแน่
 */
'use strict';
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { loadEnv } = require('../../api/src/env');

const ROOT = path.resolve(__dirname, '..', '..');
const API = path.join(ROOT, 'api');
const OPS = path.resolve(__dirname, '..');
const LOGS = path.join(ROOT, 'logs');
const API_PORT = 8080;
const FW_RULE = 'ResFlow 8080';
const ROLE_ARG = (process.argv.find((a) => a.startsWith('--role=')) || '').slice(7);
let ROLE = 'branch';   // ตั้งจริงใน main()
const hqPort = () => parseInt(process.env.HQ_PORT || '8090', 10);
const hqUrl = () => `http://localhost:${hqPort()}/${String(process.env.HQ_WEB_PATH || '').replace(/^\/+|\/+$/g, '') || 'hq'}/`;

fs.mkdirSync(LOGS, { recursive: true });
const LOG_FILE = path.join(LOGS, 'install.log');
const stamp = () => new Date().toLocaleString('sv-SE').replace('T', ' ');
function log(m) {
    console.log(m);
    fs.appendFileSync(LOG_FILE, `${stamp()}  ${m}\n`);
}
const skip = (name, why = 'มีแล้ว') => log(`  ✓ ${name} — ข้าม (${why})`);
const doing = (name) => log(`  → ${name}`);

/** หยุดทั้งหมด พร้อมบอกวิธีแก้ — กดไฟล์ติดตั้งอีกครั้งจะทำต่อจากขั้นนี้ */
class Stop extends Error {}
const stop = (msg) => { throw new Stop(msg); };

/** รันคำสั่ง · inherit = ให้คนเห็นความคืบหน้า (npm, pip) */
function run(cmd, args, { cwd = ROOT, inherit = false, shell = false } = {}) {
    const r = spawnSync(cmd, args, {
        cwd, shell, windowsHide: true, encoding: 'utf8',
        stdio: inherit ? ['ignore', 'inherit', 'inherit'] : 'pipe',
    });
    if (r.error) return { code: -1, out: r.error.message };
    return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() };
}
const ok = (cmd, args, opts) => run(cmd, args, opts).code === 0;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET ไปที่ 127.0.0.1 ตรง ๆ (fetch ของ Node บางเครื่องค้างที่ IPv6) */
function httpOk(url) {
    return new Promise((resolve) => {
        const req = http.get(url, { timeout: 3000 }, (res) => { res.resume(); resolve(res.statusCode === 200); });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
    });
}

async function waitFor(check, seconds, every = 3000) {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
        if (await check()) return true;
        await sleep(every);
    }
    return !!(await check());
}

/* ── ขั้นตอน ─────────────────────────────────────────────────────── */

/** รหัสสาขาต้องรู้ก่อน seed — ฐานผูกกับสาขาตั้งแต่ตอนนั้น แก้ .env ทีหลังแล้วเซิร์ฟเวอร์จะไม่ขึ้น */
async function askBranchCode() {
    if (!process.stdin.isTTY) return 'MAIN';
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    const ask = () => new Promise((r) => rl.question('  รหัสสาขา (อังกฤษ/ตัวเลข 2-8 ตัว · Enter = MAIN): ', r));
    try {
        for (;;) {
            const code = (await ask()).trim().toUpperCase() || 'MAIN';
            if (/^[A-Z0-9]{2,8}$/.test(code)) return code;
            console.log('  ใช้ได้เฉพาะ A-Z และ 0-9 ยาว 2-8 ตัว');
        }
    } finally {
        rl.close();
    }
}

async function stepEnv() {
    const env = path.join(ROOT, '.env');
    if (fs.existsSync(env)) return skip('.env');
    const code = ROLE === 'hq' ? 'MAIN' : await askBranchCode();   // เครื่องส่วนกลางไม่มีรหัสสาขา
    doing(ROLE === 'hq' ? 'สร้าง .env จาก .env.example' : `สร้าง .env จาก .env.example (สาขา ${code})`);
    const text = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    fs.writeFileSync(env, text.replace(/^RF_BRANCH_CODE=.*$/m, `RF_BRANCH_CODE=${code}`));
}

/** จำหน้าที่ของเครื่องไว้ใน .env — ตัวเปิดระบบ เมนู และการสำรองอ่านจากที่นี่ */
function stepRole() {
    const env = path.join(ROOT, '.env');
    const text = fs.readFileSync(env, 'utf8');
    const line = `RF_ROLE=${ROLE}`;
    fs.writeFileSync(env, /^RF_ROLE=.*$/m.test(text) ? text.replace(/^RF_ROLE=.*$/m, line) : `${text.replace(/\s*$/, '')}\n${line}\n`);
    loadEnv(env);
    log(`  ✓ หน้าที่ของเครื่องนี้: ${{ branch: 'สาขา', both: 'สาขา + ส่วนกลาง (HQ)', hq: 'ส่วนกลาง (HQ) อย่างเดียว' }[ROLE]}`);
}

/** ฐาน + ไลบรารีของ HQ แล้วสร้างผู้ใช้คนแรก (มีอยู่แล้วไม่แตะ) */
function stepHq() {
    doing('เตรียมระบบส่วนกลาง (HQ)');
    if (run(process.execPath, [path.join(__dirname, 'start-hq.js'), '--prepare'], { inherit: true }).code !== 0) {
        stop('เตรียม HQ ไม่สำเร็จ — ดูข้อความด้านบน');
    }
    const users = run('docker', ['exec', 'resflow-db', 'psql', '-U', process.env.PGUSER || 'resflow',
        '-d', process.env.HQ_PGDATABASE || 'resflow_hq', '-tAc', 'SELECT count(*) FROM hq_user']);
    if (users.code !== 0) stop('อ่านฐาน HQ ไม่ได้ — ' + users.out);
    if (users.out !== '0') return skip('ผู้ใช้ส่วนกลาง');
    if (!process.stdin.isTTY) return log('  ⚠ ยังไม่มีผู้ใช้ส่วนกลาง — สร้างตาม docs\\HQ.md');
    console.log('\n  สร้างบัญชีเข้าหน้า HQ · ชื่อผู้ใช้ owner · ตั้งรหัสผ่านอย่างน้อย 4 ตัว (ตัวอักษรจะแสดงบนจอ)');
    for (let i = 0; i < 3; i++) {
        const r = spawnSync(process.execPath, ['src/tools/create-user.js', 'owner', 'เจ้าของร้าน', 'OWNER'],
            { cwd: path.join(ROOT, 'hq'), stdio: 'inherit' });
        if (r.status === 0) return undefined;
    }
    return stop('สร้างผู้ใช้ส่วนกลางไม่สำเร็จ');
}

/** เครื่องส่วนกลางอย่างเดียว: สาขาเครื่องอื่นต้องเข้าพอร์ตนี้ได้ */
function stepHqFirewall() {
    doing(`เปิดไฟร์วอลล์พอร์ต ${hqPort()} ให้สาขาเชื่อมเข้าได้`);
    run('netsh', ['advfirewall', 'firewall', 'delete', 'rule', 'name=ResFlow HQ']);
    const r = run('netsh', ['advfirewall', 'firewall', 'add', 'rule', 'name=ResFlow HQ', 'dir=in', 'action=allow',
        'protocol=TCP', `localport=${hqPort()}`, 'profile=any']);
    if (r.code !== 0) log('  ⚠ เปิดไฟร์วอลล์ไม่สำเร็จ (ต้องรันแบบ admin)');
}

async function stepStartHq() {
    const health = () => httpOk(`http://127.0.0.1:${hqPort()}/health`);
    if (await health()) return skip('เปิด HQ', 'ทำงานอยู่');
    doing('เปิด HQ รอสูงสุด 3 นาที');
    run('schtasks', ['/Run', '/TN', 'ResFlow']);   // เปิดผ่าน Task = สิทธิ์ผู้ใช้ปกติ ไม่ใช่ admin ของหน้าต่างนี้
    if (!(await waitFor(health, 180))) stop(`HQ ยังไม่ขึ้น — ดู ${path.join(LOGS, 'start.log')} และ hq.err.log`);
    return log('  ✓ HQ พร้อม');
}

/**
 * ไม่ให้หน้าต่าง Docker Desktop เด้งทุกครั้งที่เปิดเครื่อง (= เอาติ๊ก "Open Docker Dashboard when
 * Docker Desktop starts" ออก) · Docker อ่านค่าตอนเปิด จึงมีผลตั้งแต่เปิดเครื่องรอบถัดไป
 * แก้เป็นข้อความตรง ๆ ไม่ parse/เขียน JSON ใหม่ — คงรูปแบบเดิมของไฟล์ Docker ไว้
 * ตรรกะเดียวกับ DockerQuiet ใน run-resflow.ps1
 */
function dockerQuiet() {
    const dir = path.join(process.env.APPDATA || '', 'Docker');
    for (const [file, key] of [['settings-store.json', 'OpenUIOnStartupDisabled'], ['settings.json', 'openUIOnStartupDisabled']]) {
        const f = path.join(dir, file);
        try {
            if (!fs.existsSync(f)) continue;
            const txt = fs.readFileSync(f, 'utf8');
            if (new RegExp(`"${key}"\\s*:\\s*true`).test(txt)) continue;
            const off = new RegExp(`("${key}"\\s*:\\s*)false`);
            const out = off.test(txt) ? txt.replace(off, '$1true')
                : /^\s*\{\s*\}\s*$/.test(txt) ? `{ "${key}": true }`
                : txt.replace(/^\s*\{/, `{\n  "${key}": true,`);
            fs.writeFileSync(f, out, 'utf8');                      // Node เขียน UTF-8 ไม่มี BOM — Docker อ่าน BOM ไม่ได้
            log('  ✓ ตั้ง Docker ไม่ให้เด้งหน้าต่างตอนเปิดเครื่อง');
        } catch (err) {
            log('  ⚠ ตั้ง Docker ไม่ให้เด้งหน้าต่างไม่ได้: ' + err.message);
        }
    }
}

async function stepDocker() {
    const ready = () => ok('docker', ['info']);
    if (ready()) { dockerQuiet(); return skip('Docker', 'พร้อมแล้ว'); }
    const exe = [
        path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe'),
        path.join(process.env.LOCALAPPDATA || '', 'Programs', 'DockerDesktop', 'Docker Desktop.exe'),
    ].find((p) => fs.existsSync(p));
    if (!exe) stop('ไม่พบ Docker Desktop — กดไฟล์ติดตั้งอีกครั้งเพื่อลงใหม่');
    doing('เปิด Docker Desktop แล้วรอให้พร้อม (สูงสุด 5 นาที)');
    // เปิดผ่าน explorer → Docker ทำงานด้วยสิทธิ์ผู้ใช้ปกติ ไม่ใช่สิทธิ์ admin ของหน้าต่างนี้
    spawn('explorer.exe', [exe], { detached: true, stdio: 'ignore' }).unref();
    if (!(await waitFor(ready, 300, 5000))) {
        stop('Docker ยังไม่พร้อม\n'
            + '     • ถ้า Docker Desktop ถามให้ยอมรับเงื่อนไข → กด Accept (ถ้าให้ Sign in กด Skip)\n'
            + '     • ถ้าขึ้น error เรื่อง WSL / virtualization → รีสตาร์ทเครื่อง หรือเปิด Virtualization ใน BIOS\n'
            + '     รอจนมุมซ้ายล่างขึ้น "Engine running" แล้วกดไฟล์ติดตั้งอีกครั้ง');
    }
    log('  ✓ Docker พร้อม');
    dockerQuiet();          // หลัง Docker เปิดครั้งแรกเท่านั้นไฟล์ค่าตั้งถึงจะมี
}

async function stepDatabase() {
    const ready = () => ok('docker', ['exec', 'resflow-db', 'pg_isready', '-U', 'resflow', '-d', 'resflow']);
    if (ready()) return skip('ฐานข้อมูล', 'ทำงานอยู่');
    doing('เปิดฐานข้อมูล (ครั้งแรกต้องโหลด image ราว 100 MB)');
    const r = run('docker', ['compose', 'up', '-d', 'db'], { inherit: true });
    if (r.code !== 0) stop('เปิดฐานข้อมูลไม่สำเร็จ — ดูข้อความด้านบน');
    if (!(await waitFor(ready, 120, 2000))) stop('ฐานข้อมูลไม่พร้อมภายใน 2 นาที — ลองกดไฟล์ติดตั้งอีกครั้ง');
    log('  ✓ ฐานข้อมูลพร้อม');
}

/** ไลบรารีใช้ได้จริงไหม — npm ci ที่ล้มกลางคันทิ้งโฟลเดอร์ node_modules ค้างแบบไม่ครบ
 *  .package-lock.json เขียนตอนลงเสร็จเท่านั้น · แล้วลองโหลดตัวหลักจริง */
function packagesOk() {
    if (!fs.existsSync(path.join(API, 'node_modules', '.package-lock.json'))) return false;
    return spawnSync(process.execPath, ['-e', "require('pg'); require('fastify')"], { cwd: API, stdio: 'ignore' }).status === 0;
}

function stepPackages() {
    const lock = fs.readFileSync(path.join(API, 'package-lock.json'));
    const hash = crypto.createHash('sha256').update(lock).digest('hex');
    const marker = path.join(API, 'node_modules', '.resflow-lock');
    // ไม่มี marker = ลงมือเอง (หรือรอบก่อนล้ม) — ข้ามได้เฉพาะเมื่อไลบรารีครบ
    if (packagesOk() && (!fs.existsSync(marker) || fs.readFileSync(marker, 'utf8') === hash)) {
        fs.writeFileSync(marker, hash);
        return skip('แพ็กเกจของ API');
    }
    fs.rmSync(marker, { force: true });
    doing('ติดตั้งแพ็กเกจของ API (npm ci)');
    const r = run('npm', ['ci', '--no-audit', '--no-fund'], { cwd: API, inherit: true, shell: true });
    // exit code ของ npm บน Windows เชื่อไม่ได้ — ตรวจผลจริงด้วย
    if (r.code !== 0 || !packagesOk()) {
        stop('ลงแพ็กเกจไม่สำเร็จ — 1. ปิดหน้าต่างเซิร์ฟเวอร์ ResFlow (หรือรีสตาร์ทเครื่อง) 2. เช็กอินเทอร์เน็ต 3. กดไฟล์ติดตั้งอีกครั้ง');
    }
    fs.writeFileSync(marker, hash);
}

function stepMigrate() {
    doing('อัปเดตโครงสร้างฐานข้อมูล');
    const r = run(process.execPath, ['src/db/migrate.js'], { cwd: API, inherit: true });
    if (r.code !== 0) stop('migrate ไม่สำเร็จ — ถ่ายรูปหน้าจอส่งช่าง');
}

/** ร้านจริงรับเมนูจากส่วนกลาง — เมนูตัวอย่างใส่เฉพาะเมื่อขอ (ลองระบบ) */
async function askDemoMenu() {
    if (!process.stdin.isTTY) return false;
    const rl = require('readline').createInterface({ input: process.stdin, output: process.stdout });
    try {
        const a = await new Promise((r) => rl.question('  ใส่เมนูตัวอย่างไว้ลองระบบไหม (y = ใส่ · Enter = ไม่ใส่ รับเมนูจากส่วนกลาง): ', r));
        return a.trim().toLowerCase() === 'y';
    } finally {
        rl.close();
    }
}

async function stepSeed() {
    // ใช้ตัวเชื่อมฐานของ API เอง (อ่าน .env เอง)
    const { pool } = require(path.join(API, 'src', 'db', 'pool'));
    let products = 0;
    try {
        products = (await pool.query('SELECT count(*)::int AS n FROM product')).rows[0].n;
    } finally {
        await pool.end();
    }
    if (products > 0) return skip('ข้อมูลตั้งต้น', `มีเมนูแล้ว ${products} รายการ — ไม่ทับ`);
    const demo = await askDemoMenu();
    doing(`ใส่ข้อมูลตั้งต้น (${demo ? 'เมนูตัวอย่าง · ' : 'ไม่มีเมนู · '}บัญชีผู้ใช้ รหัส demo)`);
    const r = run(process.execPath, ['src/db/seed.js', ...(demo ? [] : ['--no-menu'])], { cwd: API, inherit: true });
    if (r.code !== 0) stop('seed ไม่สำเร็จ — ถ่ายรูปหน้าจอส่งช่าง');
}

/** ตัวอ่านสลิป — ไม่มีก็ขายได้ (API ใช้ตัวอ่านในตัวแทน) จึงล้มแล้วแค่เตือน ไม่หยุด · คืน { ready, isNew } */
function stepOcr() {
    const dir = path.join(ROOT, 'ocr-svc');
    const py = path.join(dir, '.venv', 'Scripts', 'python.exe');
    const pyOv = path.join(dir, '.venv-ov', 'Scripts', 'python.exe');
    const paddleOk = () => fs.existsSync(py) && ok(py, ['-c', 'import paddleocr'], { cwd: dir });
    const ovOk = () => fs.existsSync(pyOv) && ok(pyOv, ['-c', 'import openvino, rapidocr'], { cwd: dir });
    const had = ovOk();
    // stdin = nul → คำสั่ง pause ในไฟล์ .bat ผ่านเองไม่ค้าง
    if (!paddleOk()) {
        doing('ติดตั้งตัวอ่านสลิป (โหลดราว 1.1 GB · 10–30 นาที อย่าปิดหน้าต่าง)');
        // path เต็มเสมอ — เครื่องที่ตั้ง NoDefaultCurrentDirectoryInExePath ไว้ cmd ไม่รันไฟล์ในโฟลเดอร์ปัจจุบันจากชื่อเปล่า ๆ
        if (run('cmd.exe', ['/c', path.join(dir, 'setup.bat')], { cwd: dir, inherit: true }).code !== 0) {
            log('  ⚠ ติดตั้งตัวอ่านสลิปไม่สำเร็จ — ร้านขายได้ แต่สลิปจะรอแคชเชียร์ตรวจบ่อยขึ้น · กดไฟล์ติดตั้งอีกครั้งเพื่อลองใหม่');
            return { paddle: false, ov: ovOk(), ovNew: false };
        }
    } else if (had) {
        skip('ตัวอ่านสลิป', 'มีทั้งตัวปกติและตัวเร็ว (OpenVINO)');
        return { paddle: true, ov: true, ovNew: false };
    } else {
        doing('ติดตั้งตัวอ่านสลิปแบบเร็ว (OpenVINO · โหลดราว 200 MB)');
        run('cmd.exe', ['/c', path.join(dir, 'setup-openvino.bat'), '--no-pause'], { cwd: dir, inherit: true });
    }
    const ov = ovOk();
    if (!ov) log('  ⚠ ตัวอ่านสลิปแบบเร็ว (OpenVINO) ติดตั้งไม่สำเร็จ — ใช้ตัวปกติไปก่อน (ช้ากว่า ~3 เท่า) · กดไฟล์ติดตั้งอีกครั้งตอนเน็ตดี');
    return { paddle: true, ov, ovNew: ov && !had };
}

/** ตัวอ่านสลิปที่เปิดอยู่ใช้ตัวไหน — openvino | paddleocr | null (ยังไม่ขึ้น) */
function ocrEngine() {
    return new Promise((resolve) => {
        const req = http.get('http://127.0.0.1:5102/health', { timeout: 3000 }, (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => { try { resolve(JSON.parse(body).engine || null); } catch (e) { resolve(null); } });
        });
        req.on('error', () => resolve(null));
        req.on('timeout', () => { req.destroy(); resolve(null); });
    });
}

/** ตัวอ่านสำรองในตัว API (Tesseract) — โหลดไฟล์ภาษาครั้งเดียวตอนมีเน็ต · ล้มแล้วแค่เตือน */
function stepTessdata() {
    doing('โหลดไฟล์ภาษาของตัวอ่านสลิปสำรอง');
    if (run(process.execPath, ['src/db/fetch-tessdata.js'], { cwd: API, inherit: true }).code !== 0) {
        log('  ⚠ โหลดไม่สำเร็จ — กดไฟล์ติดตั้งอีกครั้งตอนเน็ตดี');
    }
}

/** ตัวอ่านสลิปที่เปิดอยู่ใช้ตัวไหน — openvino | paddleocr | null (ยังไม่ขึ้น) */
function ocrEngine() {
    return new Promise((resolve) => {
        const req = http.get('http://127.0.0.1:5102/health', { timeout: 3000 }, (res) => {
            let body = '';
            res.on('data', (c) => { body += c; });
            res.on('end', () => { try { resolve(JSON.parse(body).engine || null); } catch (e) { resolve(null); } });
        });
        req.on('error', () => resolve(null));
        req.on('timeout', () => { req.destroy(); resolve(null); });
    });
}

function stepAutostart() {
    doing('ตั้งให้ระบบเปิดเองทุกครั้งที่ login');
    const r = run(process.execPath, [path.join(__dirname, 'install-autostart.js')]);
    log('     ' + r.out.split(/\r?\n/).join('\n     '));
    if (r.code !== 0) stop('ตั้งเปิดอัตโนมัติไม่สำเร็จ — ดูข้อความด้านบน');
}

function stepNoSleep() {
    doing('ตั้งเครื่องไม่ให้หลับเมื่อเสียบปลั๊ก');
    for (const k of ['standby-timeout-ac', 'hibernate-timeout-ac', 'disk-timeout-ac']) run('powercfg', ['/change', k, '0']);
}

function stepFirewall() {
    doing(`เปิดไฟร์วอลล์พอร์ต ${API_PORT} ให้จออื่นในร้านเข้าได้`);
    run('netsh', ['advfirewall', 'firewall', 'delete', 'rule', `name=${FW_RULE}`]);
    // ทุกโปรไฟล์ — เครื่องร้านมักถูกตั้งเครือข่ายเป็น Public โดยไม่มีใครรู้ แล้วจอทั้งร้านต่อไม่ติด
    const r = run('netsh', ['advfirewall', 'firewall', 'add', 'rule', `name=${FW_RULE}`, 'dir=in', 'action=allow',
        'protocol=TCP', `localport=${API_PORT}`, 'profile=any']);
    if (r.code !== 0) log('  ⚠ เปิดไฟร์วอลล์ไม่สำเร็จ (ต้องรันแบบ admin) — ทำเองตาม INSTALL.md ภาคผนวก ก');
}

async function stepStart(restartOcr) {
    const health = () => httpOk(`http://127.0.0.1:${API_PORT}/api/health`);
    if (restartOcr) {
        // เพิ่งลงตัวเร็ว — ตัวอ่านสลิปที่เปิดค้างอยู่ยังเป็นตัวปกติ ปิดให้ตัวเปิดระบบเลือกใหม่
        require('./kill-port').killPort(5102);
        if (await health()) { run('schtasks', ['/Run', '/TN', 'ResFlow']); return log('  ✓ เปิดตัวอ่านสลิปใหม่ (แบบเร็ว)'); }
    }
    if (await health()) return skip('เปิดระบบ', 'ทำงานอยู่');
    doing('เปิดระบบ (Docker → ฐานข้อมูล → API) รอสูงสุด 3 นาที');
    run('schtasks', ['/Run', '/TN', 'ResFlow']);
    if (!(await waitFor(health, 180))) stop(`ระบบยังไม่ขึ้น — เปิดไฟล์ ${path.join(LOGS, 'start.log')} ถ่ายรูปบรรทัดล่าง ๆ ส่งช่าง`);
    log('  ✓ ระบบพร้อม');
}

/** IP วงแลนร้าน — ตัดการ์ดเสมือนของ WSL/Docker/Hyper-V/VM ออก (เช่น vEthernet (WSL) 172.x) ไม่งั้นคนติดตั้งจดผิดตัว */
function lanIps() {
    return Object.entries(os.networkInterfaces())
        .filter(([name]) => !/vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|Bluetooth/i.test(name))
        .flatMap(([, addrs]) => addrs)
        .filter((a) => a && a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
        .map((a) => a.address);
}

/* ── หลัก ────────────────────────────────────────────────────────── */

async function main() {
    log(`══ ตั้งค่าเครื่องหลัก ResFlow ที่ ${ROOT}`);
    if (process.platform !== 'win32') stop('ใช้ได้บน Windows เท่านั้น');

    loadEnv(path.join(ROOT, '.env'));
    ROLE = ['branch', 'both', 'hq'].includes(ROLE_ARG) ? ROLE_ARG : require('./role').getRole();
    await stepEnv();
    stepRole();
    await stepDocker();
    await stepDatabase();
    if (ROLE === 'hq') return setupHqOnly();
    stepPackages();
    stepMigrate();
    await stepSeed();
    const ocr = stepOcr();
    stepTessdata();
    if (ROLE === 'both') stepHq();
    stepAutostart();
    stepNoSleep();
    stepFirewall();
    await stepStart(ocr.ovNew);
    if (ROLE === 'both') await stepStartHq();
    // ระบบเปิดค้างอยู่ก่อนติดตั้งตัวอ่านสลิป → สั่งตัวเปิดระบบอีกรอบ (เปิดเฉพาะส่วนที่ดับอยู่)
    if (ocr.paddle || ocr.ov) run('schtasks', ['/Run', '/TN', 'ResFlow']);
    // ตัวอ่านสลิปโหลดโมเดลหลัง API — รอดูว่าขึ้นด้วยตัวไหน (ไม่เกิน 2 นาที)
    let engine = null;
    if (ocr.paddle || ocr.ov) await waitFor(async () => (engine = await ocrEngine()) !== null, 120);
    spawn('explorer.exe', [`http://localhost:${API_PORT}/app/login.html`], { detached: true, stdio: 'ignore' }).unref();

    const ips = lanIps();
    console.log(`
════════════════════════════════════════════════════════
  ติดตั้งเสร็จ ✓   เข้าใช้ครั้งแรก: ชื่อ admin  รหัส demo
════════════════════════════════════════════════════════
  IP เครื่องนี้: ${ips.join(' หรือ ') || '(หาไม่เจอ — พิมพ์ ipconfig)'}
  จออื่นในร้านเปิด: http://${ips[0] || '<IP เครื่องนี้>'}:${API_PORT}/app/login.html
  ตัวอ่านสลิป: ${engine === 'openvino' ? 'แบบเร็ว (OpenVINO) ✓'
    : engine === 'paddleocr' ? 'แบบปกติ — ⚠ ตัวเร็วยังไม่ได้ลง กดไฟล์ติดตั้งอีกครั้งตอนเน็ตดี'
    : !ocr.paddle ? '⚠ ยังไม่ได้ติดตั้ง — กดไฟล์ติดตั้งอีกครั้งเพื่อลองใหม่'
    : '⚠ ยังไม่ขึ้น — รีสตาร์ทเครื่อง 1 ครั้ง ถ้ายังไม่ขึ้นส่ง logs\\ocr.err.log ให้ช่าง'}

${ROLE === 'both' ? `
  ส่วนกลาง (HQ): ${hqUrl().replace('localhost', ips[0] || 'localhost')}  ชื่อ owner
  จับคู่สาขา: หน้า HQ › สาขา › เพิ่มสาขา → ที่สาขา ภาพรวม › ส่วนกลาง กรอก http://${ips[0] || 'localhost'}:${hqPort()} กับรหัส
` : ''}
  ยังต้องทำเอง (ดู INSTALL.md ข้อ 3–6):
   1. ให้ Windows login เอง — Win+R พิมพ์ netplwiz เอาติ๊กออก
   2. BIOS: Restore on AC Power Loss = Power On
   3. จอง IP เครื่องนี้ที่เราเตอร์
   4. ตั้งค่าร้าน เปลี่ยนรหัสผ่าน เครื่องพิมพ์ จับคู่ตู้สั่งอาหาร
   5. รีสตาร์ทเครื่องหนึ่งครั้ง แล้วเช็กว่าระบบขึ้นเองภายใน 3 นาที
`);
    log('══ เสร็จ');
}

/** เครื่องส่วนกลางอย่างเดียว — ไม่มีหน้าร้าน ตัวอ่านสลิป หรือจอ */
async function setupHqOnly() {
    stepHq();
    stepAutostart();
    stepNoSleep();
    stepHqFirewall();
    await stepStartHq();
    spawn('explorer.exe', [hqUrl()], { detached: true, stdio: 'ignore' }).unref();
    const ip = lanIps()[0] || '<IP เครื่องนี้>';
    console.log(`
════════════════════════════════════════════════════════
  ติดตั้งส่วนกลาง (HQ) เสร็จ ✓
════════════════════════════════════════════════════════
  หน้า HQ: ${hqUrl()}  ชื่อ owner
  สาขาในวงเดียวกันกรอก: http://${ip}:${hqPort()}  (ต้องใส่ RF_HQ_ALLOW_HTTP=1 ใน .env ของสาขา)
  สาขาที่เชื่อมผ่านอินเทอร์เน็ตต้องมี HTTPS หน้าเครื่องนี้ — ดู docs\\HQ.md

  ยังต้องทำเอง: ให้ Windows login เอง (netplwiz) · จอง IP เครื่องนี้ที่เราเตอร์ · รีสตาร์ทหนึ่งครั้งแล้วเช็ก
`);
    log('══ เสร็จ');
}

main().then(() => process.exit(0)).catch((err) => {
    if (err instanceof Stop) {
        log(`\n  ✗ ${err.message}`);
    } else {
        log(`\n  ✗ ผิดพลาด: ${err.stack || err.message}`);
    }
    log('    แก้แล้วกดไฟล์ติดตั้งอีกครั้ง — ขั้นที่ทำเสร็จแล้วจะถูกข้าม');
    process.exit(1);
});
