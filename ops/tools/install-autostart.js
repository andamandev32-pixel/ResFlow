/**
 * ResFlow — ตั้งให้ระบบเปิดเองทุกครั้งที่ login เข้า Windows (ทำครั้งเดียว)
 *
 *   node D:\resflow\ops\tools\install-autostart.js            ตั้ง
 *   node D:\resflow\ops\tools\install-autostart.js --remove   ถอน
 *
 * ลงทะเบียน Task Scheduler ชื่อ "ResFlow" (เมื่อ login + หน่วง 30 วิ) → เรียก run-resflow.ps1
 * และ "ResFlow Backup" ทุกคืน 23:30 → ops/backup.js (เครื่องปิดตอนนั้น = ทำตอนเปิดครั้งถัดไป)
 *
 * ทำไมเป็น Node ไม่ใช่ PowerShell: แอนตี้ไวรัสจับสคริปต์ PowerShell ที่ตั้งตัวเองให้เปิดอัตโนมัติว่าเป็นมัลแวร์
 *   (บล็อก install-autostart.ps1 / start-resflow.ps1 จน git อ่านไม่ได้ และลบทางลัดใน Startup ทิ้งเงียบ ๆ — 08/10/2569)
 * ทำไม action เรียกผ่าน cmd: บนเครื่องร้าน PowerShell ที่ Task Scheduler เปิดตรง ๆ ค้างนิ่งไม่ทำงาน แต่ผ่าน cmd ได้
 *
 * ⚠️ ต้องให้ Windows login เองตอนเปิดเครื่อง (Docker Desktop ทำงานเฉพาะตอนมีผู้ใช้ login)
 *    ตั้งได้ด้วยคำสั่ง netplwiz → เอาติ๊ก "Users must enter a user name and password" ออก
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const TASK = 'ResFlow';
const BACKUP_TASK = 'ResFlow Backup';
const OPS = path.resolve(__dirname, '..');   // ย้ายไฟล์นี้มา ops/tools 19/10/2569 — งานที่ตั้งยังชี้ ops/ เหมือนเดิม
const SCRIPT = path.join(OPS, 'run-resflow.ps1');
// ทางลัดของวิธีเดิม — ลบทิ้งทั้งตอนตั้งและถอน กันเปิดซ้อน
const OLD_LNK = path.join(process.env.APPDATA || '', 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', 'ResFlow.lnk');

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function schtasks(args) {
    const r = spawnSync('schtasks', args, { encoding: 'utf8', windowsHide: true });
    return { code: r.status, out: ((r.stdout || '') + (r.stderr || '')).trim() };
}

function fail(msg, out) {
    console.error('!! ' + msg);
    if (out) console.error('   ' + out);
    if (/access|denied|ปฏิเสธ/i.test(out || '')) {
        console.error('   เปิด PowerShell แบบ Run as administrator แล้วสั่งใหม่');
    }
    process.exit(1);
}

if (process.platform !== 'win32') fail('ใช้ได้บน Windows เท่านั้น');
try {
    fs.rmSync(OLD_LNK, { force: true });
} catch {
    // แอนตี้ไวรัสล็อกไฟล์ไว้ (เจอจริง) — ไม่เป็นไร ทางลัดที่ถูกล็อกก็ไม่ทำงานอยู่แล้ว
    console.log(`(ลบทางลัดเก่าไม่ได้ — ถูกแอนตี้ไวรัสล็อก ลบเองทีหลังได้: ${OLD_LNK})`);
}

if (process.argv.includes('--remove')) {
    const r = schtasks(['/Delete', '/TN', TASK, '/F']);
    schtasks(['/Delete', '/TN', BACKUP_TASK, '/F']);
    console.log(r.code === 0 ? 'ถอนการเปิดอัตโนมัติ (และสำรองข้อมูลอัตโนมัติ) แล้ว' : 'ไม่มีการตั้งเปิดอัตโนมัติอยู่แล้ว');
    process.exit(0);
}

if (!fs.existsSync(SCRIPT)) fail('ไม่พบ ' + SCRIPT);

const user = `${process.env.USERDOMAIN}\\${process.env.USERNAME}`;
const cmdExe = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe';
const args = `/c powershell -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${SCRIPT}"`;

const xml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>ResFlow — เปิด Docker ฐานข้อมูล API (ลองซ้ำจนติด)</Description>
  </RegistrationInfo>
  <Triggers>
    <LogonTrigger>
      <Enabled>true</Enabled>
      <UserId>${xmlEsc(user)}</UserId>
      <Delay>PT30S</Delay>
    </LogonTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xmlEsc(user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEsc(cmdExe)}</Command>
      <Arguments>${xmlEsc(args)}</Arguments>
      <WorkingDirectory>${xmlEsc(OPS)}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;

// schtasks อ่าน XML ที่ประกาศ UTF-16 ต้องเป็น UTF-16 LE มี BOM
const file = path.join(os.tmpdir(), `resflow-task-${process.pid}.xml`);
fs.writeFileSync(file, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xml, 'utf16le')]));
const r = schtasks(['/Create', '/TN', TASK, '/XML', file, '/F']);
fs.rmSync(file, { force: true });
if (r.code !== 0) fail('ลงทะเบียน Task Scheduler ไม่สำเร็จ', r.out);

console.log(`ตั้งแล้ว: Task Scheduler → ${TASK} (ทำงานทุกครั้งที่ ${user} login)`);

/* ── สำรองข้อมูลทุกคืน — ฮาร์ดดิสก์เสียทีเดียว ยอดขายกับเมนูหายหมดถ้าไม่มีไฟล์สำรอง ──
   StartWhenAvailable: ร้านปิดเครื่องก่อน 23:30 → สำรองตอนเปิดเครื่องวันรุ่งขึ้นแทน (ไม่ข้ามวัน)
   เรียก node ตรง ๆ (ไม่ผ่าน PowerShell — แอนตี้ไวรัสไม่ชอบ) · ซ่อนหน้าต่าง */
const backupXml = `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo>
    <Description>ResFlow — สำรองฐานข้อมูลและภาพสลิปทุกคืน (เก็บย้อนหลัง 30 วัน ที่ backup\)</Description>
  </RegistrationInfo>
  <Triggers>
    <CalendarTrigger>
      <StartBoundary>2026-01-01T23:30:00</StartBoundary>
      <Enabled>true</Enabled>
      <ScheduleByDay><DaysInterval>1</DaysInterval></ScheduleByDay>
    </CalendarTrigger>
  </Triggers>
  <Principals>
    <Principal id="Author">
      <UserId>${xmlEsc(user)}</UserId>
      <LogonType>InteractiveToken</LogonType>
      <RunLevel>LeastPrivilege</RunLevel>
    </Principal>
  </Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <ExecutionTimeLimit>PT30M</ExecutionTimeLimit>
    <Hidden>true</Hidden>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author">
    <Exec>
      <Command>${xmlEsc(process.execPath)}</Command>
      <Arguments>${xmlEsc('"' + path.join(OPS, 'backup.js') + '" --reason=nightly')}</Arguments>
      <WorkingDirectory>${xmlEsc(path.resolve(OPS, '..'))}</WorkingDirectory>
    </Exec>
  </Actions>
</Task>
`;
const bfile = path.join(os.tmpdir(), `resflow-backup-task-${process.pid}.xml`);
fs.writeFileSync(bfile, Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(backupXml, 'utf16le')]));
const br = schtasks(['/Create', '/TN', BACKUP_TASK, '/XML', bfile, '/F']);
fs.rmSync(bfile, { force: true });
if (br.code !== 0) fail('ลงทะเบียนงานสำรองข้อมูลไม่สำเร็จ', br.out);
console.log(`ตั้งแล้ว: Task Scheduler → ${BACKUP_TASK} (ทุกคืน 23:30 · เก็บที่ backup\)`);
