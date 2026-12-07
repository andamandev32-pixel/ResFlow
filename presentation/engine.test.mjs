// node presentation/engine.test.mjs
import { createRequire } from 'module';
import assert from 'assert/strict';
const require = createRequire(import.meta.url);
const { Engine, line } = require('./engine.js');

let n = 0;
const t = (name, f) => { f(); n++; console.log('ok', name); };
const one = (E) => E.newOrder([line('P-SK1', { style: 1 }), line('P-DR2')]);
const readyAll = (E, o) => E.tickets.filter((k) => k.oid === o.id).forEach((k) => E.ticketReady(k.id));

t('ราคาและตัวเลือกสุกี้', () => {
  const l = line('P-SK1', { style: 1, noodle: 1, sauce: 3, size: 1 });
  assert.equal(l.price, 79);
  assert.deepEqual(l.opts, ['สุกี้แห้ง', 'บะหมี่', 'น้ำจิ้มเผ็ดมาก', 'พิเศษ']);
});

t('สลิปถูกต้อง → ผ่าน เข้าครัว แยกใบตามสถานี', () => {
  const E = new Engine(), o = one(E);
  assert.equal(o.no, 'A001');
  E.choosePay(o.id, 'SLIP');
  assert.equal(E.submitSlip(o.id, 'ok').verdict, 'PASS');
  assert.equal(o.status, 'SENT_TO_KITCHEN');
  assert.deepEqual(E.tickets.map((k) => k.station).sort(), ['BAR', 'KITCHEN']);
  assert.equal(E.mvpStep(o), 3);
});

t('สลิปภาพไม่ชัด → รอพนักงานตรวจ แล้วยืนยันได้', () => {
  const E = new Engine(), o = one(E);
  E.choosePay(o.id, 'SLIP');
  assert.equal(E.submitSlip(o.id, 'blur').verdict, 'WARN');
  assert.equal(o.status, 'PAYMENT_REVIEW');
  assert.equal(E.tickets.length, 0);
  E.approveSlip(o.id);
  assert.equal(o.status, 'SENT_TO_KITCHEN');
});

t('สลิปยอดไม่ตรง และสลิปซ้ำ → ไม่ผ่าน ยังรอชำระ', () => {
  const E = new Engine(), o = one(E);
  E.choosePay(o.id, 'SLIP');
  assert.equal(E.submitSlip(o.id, 'amount').verdict, 'FAIL');
  assert.equal(E.submitSlip(o.id, 'dup').verdict, 'FAIL');
  assert.equal(o.status, 'WAITING_PAYMENT');
  assert.equal(E.submitSlip(o.id, 'ok').verdict, 'PASS');
});

t('ปฏิเสธสลิป → ยกเลิกพร้อมเหตุผล', () => {
  const E = new Engine(), o = one(E);
  E.choosePay(o.id, 'SLIP'); E.submitSlip(o.id, 'blur'); E.rejectSlip(o.id);
  assert.equal(o.status, 'CANCELLED'); assert.ok(o.reason);
});

t('Beam QR สำเร็จ → เข้าครัวโดยไม่ผ่านแคชเชียร์', () => {
  const E = new Engine(), o = one(E);
  E.gatewayCreate(o.id, 'BEAM_QR');
  assert.equal(o.status, 'WAITING_PAYMENT');
  E.gatewayResult(o.id, true);
  assert.equal(o.status, 'SENT_TO_KITCHEN'); assert.equal(o.gw.step, 6);
});

t('Beam QR หมดเวลา → รอพนักงานตรวจ ไม่ยกเลิกเอง', () => {
  const E = new Engine(), o = one(E);
  E.gatewayCreate(o.id, 'BEAM_QR'); E.gatewayExpire(o.id);
  assert.equal(o.status, 'PAYMENT_TIMEOUT');
});

t('EDC ไม่อนุมัติแล้วแตะใหม่ → อนุมัติ', () => {
  const E = new Engine(), o = one(E);
  E.gatewayCreate(o.id, 'EDC'); E.gatewayResult(o.id, false);
  assert.equal(o.status, 'WAITING_PAYMENT'); assert.equal(o.gw.state, 'FAIL');
  E.gatewayCreate(o.id, 'EDC'); E.gatewayResult(o.id, true);
  assert.equal(o.status, 'SENT_TO_KITCHEN');
});

t('ครัวพร้อมครบทุกสถานี → ตัดยอด เรียกคิว ส่งมอบ (MVP ครบ 5 ขั้น)', () => {
  const E = new Engine(), o = one(E), seen = [];
  E.on((ty) => seen.push(ty));
  E.choosePay(o.id, 'CASH'); E.takeCash(o.id);
  const [a, b] = E.tickets;
  E.ticketReady(a.id);
  assert.equal(o.status, 'PREPARING'); assert.equal(E.sales.total, 0);
  E.ticketReady(b.id);
  assert.equal(o.status, 'READY'); assert.equal(E.mvpStep(o), 4);
  assert.equal(E.sales.total, o.total); assert.equal(E.sales.byPay.CASH, o.total);
  assert.ok(seen.includes('sale') && seen.includes('ready'));
  E.handOver(o.id);
  assert.equal(o.status, 'COMPLETED'); assert.equal(E.mvpStep(o), 5);
});

t('เปิดโต๊ะ สั่ง 2 รอบ ขอเช็คบิล ปิดบิลด้วยสลิป', () => {
  const E = new Engine(), b = E.openTable(5, 2);
  E.addRound(b.id, [line('P-SK1')]); E.addRound(b.id, [line('P-SS1'), line('P-DR1')]);
  assert.equal(b.rounds, 2);
  assert.ok(E.tickets.some((k) => k.label === 'โต๊ะ 5 · รอบ 2'));
  readyAll(E, b);
  assert.equal(b.status, 'OPEN_TAB');
  E.requestBill(b.id); E.closeBill(b.id, 'SLIP');
  assert.equal(b.status, 'COMPLETED'); assert.equal(E.sales.total, 59 + 99 + 35);
  assert.equal(E.tables.find((x) => x.no === 5).sid, null);
});

t('เปลี่ยนสถานะผิดผัง → error', () => {
  const E = new Engine(), o = one(E);
  assert.throws(() => E.handOver(o.id), /invalid_/);
  const b = E.openTable(1);
  assert.throws(() => E.closeBill(b.id, 'CASH'), /invalid_/);
});

t('ข้อมูลตัวอย่าง', () => {
  const E = new Engine(); E.seed();
  const s = E.summary();
  assert.ok(s.sales > 0 && s.bills >= 6 && s.review === 1 && s.openTables === 1 && s.kitchen > 0);
});
console.log(n, 'tests passed');
