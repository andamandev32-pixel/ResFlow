/* ตัวจำลองออเดอร์ ResFlow — ใช้ผังสถานะจาก shared/cf-flow.js และกฎตรวจสลิปจาก shared/cf-slip-rules.js
   ทำงานในเบราว์เซอร์ล้วน ๆ (ไม่มีเซิร์ฟเวอร์) ทุกจอในสไลด์อ่านข้อมูลจากที่นี่ */
(function (root) {
  const need = (k, f) => root[k] || (typeof require !== 'undefined' ? require(f)[k] : null);
  const Flow = need('CFFlow', '../shared/cf-flow.js');
  const Slip = need('CFSlipRules', '../shared/cf-slip-rules.js');
  const MIN = 60000;

  /* เมนูตัวอย่างจาก app/js/cf-data.js (ชื่อและราคาสมมติ ร้านต้องยืนยัน) */
  const CATS = [
    { id: 'C-SUKI', name: 'สุกี้', art: 'sukisoup' }, { id: 'C-SUKI-SP', name: 'สุกี้พิเศษ', art: 'sukisoup' },
    { id: 'C-APP', name: 'ของทานเล่น', art: 'plate' }, { id: 'C-SIDE', name: 'ของเพิ่ม', art: 'noodle' },
    { id: 'C-DRINK', name: 'เครื่องดื่ม', art: 'icedtea' }, { id: 'C-DESSERT', name: 'ของหวาน', art: 'cake' },
  ];
  const M = (id, name, cat, price, station, extra) => Object.assign({ id, name, cat, price, station }, extra || {});
  const MENU = [
    M('P-SK1', 'สุกี้หมู', 'C-SUKI', 59, 'KITCHEN', { rec: 1 }), M('P-SK2', 'สุกี้ไก่', 'C-SUKI', 59, 'KITCHEN'),
    M('P-SK3', 'สุกี้หมูนุ่ม', 'C-SUKI', 69, 'KITCHEN', { rec: 1 }), M('P-SK4', 'สุกี้เนื้อ', 'C-SUKI', 89, 'KITCHEN'),
    M('P-SS1', 'สุกี้ทะเล', 'C-SUKI-SP', 99, 'KITCHEN', { rec: 1 }), M('P-SS2', 'สุกี้กุ้ง', 'C-SUKI-SP', 109, 'KITCHEN'),
    M('P-SS3', 'สุกี้รวมมิตร', 'C-SUKI-SP', 119, 'KITCHEN'), M('P-SS4', 'สุกี้ทะเลจัมโบ้', 'C-SUKI-SP', 149, 'KITCHEN'),
    M('P-AP1', 'เกี๊ยวทอด', 'C-APP', 49, 'KITCHEN'), M('P-AP2', 'ไก่ทอด', 'C-APP', 69, 'KITCHEN'), M('P-AP3', 'เฟรนช์ฟรายส์', 'C-APP', 49, 'KITCHEN'),
    M('P-SD1', 'ข้าวสวย', 'C-SIDE', 10, 'KITCHEN'), M('P-SD2', 'ไข่ดาว', 'C-SIDE', 10, 'KITCHEN'), M('P-SD3', 'เกี๊ยวกุ้ง', 'C-SIDE', 39, 'KITCHEN'), M('P-SD4', 'ลูกชิ้นปลา', 'C-SIDE', 29, 'KITCHEN'),
    M('P-DR1', 'ชาเขียวเย็น', 'C-DRINK', 35, 'BAR'), M('P-DR2', 'ชาไทยเย็น', 'C-DRINK', 35, 'BAR'), M('P-DR3', 'น้ำเก๊กฮวย', 'C-DRINK', 25, 'BAR'),
    M('P-DR4', 'น้ำลำไย', 'C-DRINK', 25, 'BAR'), M('P-DR5', 'น้ำอัดลม', 'C-DRINK', 20, 'BAR', { art: 'soda' }), M('P-DR6', 'น้ำดื่ม', 'C-DRINK', 10, 'BAR', { art: 'soda' }),
    M('P-DS1', 'ไอศกรีมกะทิ', 'C-DESSERT', 39, 'DESSERT'), M('P-DS2', 'บัวลอยน้ำขิง', 'C-DESSERT', 39, 'DESSERT'), M('P-DS3', 'ทับทิมกรอบ', 'C-DESSERT', 39, 'DESSERT'),
    M('P-DS4', 'เฉาก๊วยนมสด', 'C-DESSERT', 35, 'DESSERT', { soldOut: 1 }),
  ];
  /* ตัวเลือกสุกี้ — ลำดับเดียวกับสลิปครัว */
  const OPTS = [
    { id: 'style', name: 'แบบ', req: 1, ch: [['น้ำ', 0], ['แห้ง', 0]] },
    { id: 'noodle', name: 'เส้น', req: 1, ch: [['วุ้นเส้น', 0], ['บะหมี่', 0], ['ไม่ใส่เส้น', 0]] },
    { id: 'sauce', name: 'น้ำจิ้ม', req: 1, ch: [['ไม่เผ็ด', 0], ['เผ็ดน้อย', 0], ['เผ็ดกลาง', 0], ['เผ็ดมาก', 0]], def: 1 },
    { id: 'size', name: 'ขนาด', req: 0, ch: [['ธรรมดา', 0], ['พิเศษ', 20]] },
  ];
  const STATIONS = { KITCHEN: 'ครัวร้อน', BAR: 'บาร์', DESSERT: 'ของหวาน' };
  const PAY = { SLIP: 'QR ร้าน + สลิป', BEAM_QR: 'QR พร้อมเพย์ (Beam)', EDC: 'บัตร / e-wallet (EDC)', CASH: 'เงินสด' };
  const STATUS_TH = {
    ORDER_CONFIRMED: 'ยืนยันออเดอร์', WAITING_CASH: 'รอรับเงินสด', WAITING_PAYMENT: 'รอชำระ', PAYMENT_REVIEW: 'รอตรวจสลิป',
    PAYMENT_TIMEOUT: 'หมดเวลาชำระ', PAYMENT_FAILED: 'ชำระไม่สำเร็จ', PAID: 'ชำระแล้ว', SENT_TO_KITCHEN: 'ส่งครัวแล้ว',
    PREPARING: 'กำลังทำ', READY: 'พร้อมรับ', SERVED: 'ส่งมอบแล้ว', COMPLETED: 'ปิดรายการ', CANCELLED: 'ยกเลิก',
    OPEN_TAB: 'เปิดโต๊ะ', BILL_REQUESTED: 'ขอเช็คบิล',
  };
  const p3 = (n) => String(n).padStart(3, '0');
  const SAY_CH = { A: 'เอ', T: 'ที', 0: 'ศูนย์', 1: 'หนึ่ง', 2: 'สอง', 3: 'สาม', 4: 'สี่', 5: 'ห้า', 6: 'หก', 7: 'เจ็ด', 8: 'แปด', 9: 'เก้า' };
  const menu = (id) => MENU.find((m) => m.id === id);
  /** ราคาและป้ายตัวเลือกของสินค้าหนึ่งรายการ */
  function line(pid, pick, qty) {
    const m = menu(pid), opts = [];
    let price = m.price;
    if (m.cat === 'C-SUKI' || m.cat === 'C-SUKI-SP') {
      OPTS.forEach((g) => {
        const i = pick && pick[g.id] != null ? pick[g.id] : (g.def || 0);
        const c = g.ch[i];
        if (g.id === 'size' && i === 0) return;
        opts.push(g.id === 'sauce' ? 'น้ำจิ้ม' + c[0] : g.id === 'style' ? 'สุกี้' + c[0] : c[0]);
        price += c[1];
      });
    }
    return { pid, name: m.name, opts, qty: qty || 1, price, station: m.station };
  }

  class Engine {
    constructor() { this.subs = []; this.clear(true); }
    on(f) { this.subs.push(f); }
    emit(type, o, x) { for (const f of this.subs) { try { f(type, o, x || {}); } catch (e) { console.error(e); } } }
    clear(silent) {
      this.orders = []; this.tickets = []; this.tables = []; this.feed = [];
      this.seq = 0; this.tk = 0; this.rc = this.rc || 0; this.refs = new Set(['014SIM0000000001']);
      this.sales = { total: 0, bills: 0, byPay: { SLIP: 0, BEAM_QR: 0, EDC: 0, CASH: 0 } };
      this.nextId = this.nextId || 1;
      for (let n = 1; n <= 8; n++) this.tables.push({ no: n, seats: n <= 4 ? 2 : 4, sid: null });
      if (!silent) this.emit('reset');
    }
    get(id) { return this.orders.find((o) => o.id === id); }
    log(t, o) { this.feed.unshift({ t, n: o.label || o.no, at: Date.now() }); this.feed.length = Math.min(this.feed.length, 40); }
    /** เปลี่ยนสถานะตามผังจริง ข้ามขั้นที่ผิดกฎไม่ได้ */
    go(o, to) {
      if (!Flow.canGo(o.status, to, o.mode)) throw new Error(`invalid_${o.status}_to_${to}`);
      o.status = to;
      const s = Flow.stampFor(to); if (s) o.ts[s] = Date.now();
      return o;
    }

    /* ---------- จ่ายก่อน (PAY_FIRST) ---------- */
    newOrder(lines, dining) {
      const total = lines.reduce((a, l) => a + l.price * l.qty, 0);
      const o = { id: this.nextId++, no: 'A' + p3(++this.seq), mode: 'PAY_FIRST', dining: dining || 'DINE_IN', lines, total, status: 'DRAFT', pay: null, slip: null, gw: null, saleClosed: false, ts: { createdAt: Date.now() } };
      this.orders.push(o); this.go(o, 'ORDER_CONFIRMED'); this.log('สั่งที่ตู้', o); this.emit('new', o);
      return o;
    }
    choosePay(id, method) {
      const o = this.get(id);
      o.pay = method; o.gw = null; o.slip = null;
      if (method === 'CASH') { if (o.status !== 'WAITING_CASH') this.go(o, 'WAITING_CASH'); }
      else if (o.status !== 'WAITING_PAYMENT') this.go(o, 'WAITING_PAYMENT');
      o.ts.qrAt = Date.now();
      this.emit('update', o);
      return o;
    }
    /** โหมดตรวจสลิป: kind = ok | amount | dup | blur → ผลจาก CFSlipRules.check() */
    submitSlip(id, kind) {
      const o = this.get(id), now = Date.now();
      const ref = kind === 'dup' ? [...this.refs][this.refs.size - 1] : kind === 'blur' ? null : '014SIM' + String(now).slice(-8) + p3(++this.rc % 1000);
      const p = { amount: kind === 'amount' ? o.total - 20 : kind === 'blur' ? null : o.total, txAt: kind === 'blur' ? null : new Date(now - 20000), ref, bank: 'SCB' };
      const r = Slip.check(p, { amount: o.total, qrCreatedAt: new Date(o.ts.qrAt - MIN), qrExpiresAt: new Date(o.ts.qrAt + 5 * MIN), refSeen: !!ref && this.refs.has(ref), now: new Date(now) });
      o.slip = { kind, p, verdict: r.verdict, checks: r.checks, at: now };
      if (r.verdict === 'PASS') { this.refs.add(ref); this.log('สลิปผ่าน', o); this.settle(o); }
      else if (r.verdict === 'WARN') { this.go(o, 'PAYMENT_REVIEW'); this.log('สลิปรอตรวจ', o); this.emit('update', o); }
      else { this.log('สลิปไม่ผ่าน', o); this.emit('update', o); }
      return r;
    }
    approveSlip(id) { const o = this.get(id); this.log('ยืนยันสลิป', o); this.settle(o); return o; }
    rejectSlip(id) { const o = this.get(id); this.go(o, 'PAYMENT_FAILED'); this.go(o, 'CANCELLED'); o.reason = 'สลิปไม่ถูกต้อง'; this.log('ปฏิเสธสลิป', o); this.emit('update', o); return o; }
    /** โหมด Payment Gateway: kind = BEAM_QR | EDC · step ใช้วาดเส้นทางการชำระ */
    gatewayCreate(id, kind) {
      const o = this.get(id);
      this.choosePay(id, kind);
      o.gw = { kind, state: 'PENDING', step: 1, exp: Date.now() + 5 * MIN };
      this.emit('update', o); return o;
    }
    gatewayStep(id, step) { const o = this.get(id); o.gw.step = step; this.emit('gw', o); return o; }
    gatewayResult(id, ok) {
      const o = this.get(id);
      if (ok) { o.gw.state = 'OK'; o.gw.step = 5; this.log(o.gw.kind === 'EDC' ? 'EDC อนุมัติ' : 'Beam ยืนยันชำระ', o); this.settle(o); o.gw.step = 6; this.emit('gw', o); }
      else { o.gw.state = 'FAIL'; this.log('บัตรไม่อนุมัติ', o); this.emit('update', o); }
      return o;
    }
    gatewayExpire(id) { const o = this.get(id); this.go(o, 'PAYMENT_TIMEOUT'); o.gw.state = 'EXPIRED'; this.go(o, 'CANCELLED'); o.reason = 'QR หมดเวลา'; this.log('QR หมดเวลา ยกเลิก', o); this.emit('update', o); return o; }
    cancel(id, reason) { const o = this.get(id); this.go(o, 'CANCELLED'); o.reason = reason || 'ลูกค้ายกเลิก'; this.log('ยกเลิก', o); this.emit('update', o); return o; }
    takeCash(id) { const o = this.get(id); this.log('รับเงินสด', o); this.settle(o); return o; }
    /** settlePaid(): ทุกช่องทางจบที่นี่ → ชำระแล้ว → ส่งครัว แยกใบตามสถานี */
    settle(o) {
      if (o.status !== 'PAID') this.go(o, 'PAID');
      this.go(o, 'SENT_TO_KITCHEN');
      this.ticketsFor(o, o.lines, o.no);
      this.log('ส่งครัว', o); this.emit('kitchen', o);
    }
    ticketsFor(o, lines, label) {
      const by = {};
      lines.forEach((l) => { (by[l.station] = by[l.station] || []).push(l); });
      Object.keys(by).forEach((st) => this.tickets.push({ id: ++this.tk, oid: o.id, label, station: st, lines: by[st], state: 'NEW', at: Date.now() }));
    }
    /** ครัวกด "พร้อมเสิร์ฟ" — ครบทุกสถานีแล้วออเดอร์พร้อมรับ ตัดยอด และเรียกคิว */
    ticketReady(tid) {
      const t = this.tickets.find((x) => x.id === tid); if (!t || t.state === 'READY') return null;
      t.state = 'READY'; t.doneAt = Date.now();
      const o = this.get(t.oid);
      if (o.mode === 'OPEN_TABLE') { this.log('พร้อมเสิร์ฟ', { label: t.label }); this.emit('update', o); return o; }
      const left = this.tickets.filter((x) => x.oid === o.id && x.state !== 'READY').length;
      if (left) { if (o.status === 'SENT_TO_KITCHEN') this.go(o, 'PREPARING'); this.emit('update', o); return o; }
      this.go(o, 'READY'); this.log('พร้อมรับ', o);
      this.closeSale(o);
      this.emit('ready', o, { say: this.say(o) });
      return o;
    }
    /** ตัดยอด: ปิดบิลและนับเข้ายอดขายวันนี้ */
    closeSale(o) {
      if (o.saleClosed) return;
      o.saleClosed = true; o.ts.saleAt = Date.now();
      this.sales.total += o.total; this.sales.bills++; this.sales.byPay[o.pay] = (this.sales.byPay[o.pay] || 0) + o.total;
      this.log('ตัดยอด ฿' + o.total, o); this.emit('sale', o);
    }
    handOver(id) { const o = this.get(id); this.go(o, 'SERVED'); this.go(o, 'COMPLETED'); this.log('ส่งมอบ', o); this.emit('served', o); return o; }
    /** ข้อความเรียกคิว (เสียงผู้ชาย) อ่านเลขเป็นคำไทยทีละตัว คั่นด้วยจุลภาคให้เว้นจังหวะ */
    say(o) { return `ขอเชิญหมายเลข, ${o.no.split('').map((c) => SAY_CH[c] || c).join(' ')}, รับอาหารที่เคาน์เตอร์ครับ`; }
    /** แถบ MVP: จำนวนขั้นที่ผ่านแล้ว 0-5 (สั่ง จ่าย เข้าครัว ตัดยอด ส่งมอบ) */
    mvpStep(o) {
      if (!o) return 0;
      if (['SERVED', 'COMPLETED'].includes(o.status)) return 5;
      if (o.saleClosed) return 4;
      if (['SENT_TO_KITCHEN', 'PREPARING', 'READY'].includes(o.status)) return 3;
      if (o.status === 'PAID') return 2;
      return o.status === 'CANCELLED' ? 0 : 1;
    }
    latest() { return this.orders.filter((o) => o.mode === 'PAY_FIRST').slice(-1)[0] || null; }
    list(sts, mode) { return this.orders.filter((o) => sts.includes(o.status) && (!mode || o.mode === mode)); }

    /* ---------- เปิดโต๊ะ (OPEN_TABLE) ---------- */
    openTable(no, guests) {
      const t = this.tables.find((x) => x.no === no); if (t.sid) return this.get(t.sid);
      const o = { id: this.nextId++, no: 'T' + no, label: 'โต๊ะ ' + no, table: no, guests: guests || 2, mode: 'OPEN_TABLE', lines: [], total: 0, rounds: 0, status: 'OPEN_TAB', pay: null, saleClosed: false, token: Math.random().toString(36).slice(2, 8).toUpperCase(), ts: { createdAt: Date.now() } };
      this.orders.push(o); t.sid = o.id; this.log('เปิดโต๊ะ พิมพ์สลิป QR', o); this.emit('table', o);
      return o;
    }
    addRound(id, lines) {
      const o = this.get(id); if (o.status !== 'OPEN_TAB') throw new Error('bill_not_open');
      o.rounds++; lines.forEach((l) => { l.round = o.rounds; }); o.lines = o.lines.concat(lines); o.total += lines.reduce((a, l) => a + l.price * l.qty, 0);
      this.ticketsFor(o, lines, `โต๊ะ ${o.table} · รอบ ${o.rounds}`);
      this.log(`สั่งรอบ ${o.rounds}`, o); this.emit('kitchen', o);
      return o;
    }
    requestBill(id) { const o = this.get(id); this.go(o, 'BILL_REQUESTED'); this.log('ขอเช็คบิล', o); this.emit('table', o); return o; }
    /** แคชเชียร์สแกนสลิป QR ปิดบิล — method: SLIP | BEAM_QR | EDC | CASH */
    closeBill(id, method) {
      const o = this.get(id);
      o.pay = method;
      this.go(o, method === 'CASH' ? 'WAITING_CASH' : 'WAITING_PAYMENT');
      if (method === 'SLIP') {
        const r = Slip.check({ amount: o.total, txAt: new Date(), ref: '014TB' + Date.now() }, { amount: o.total, qrCreatedAt: new Date(Date.now() - MIN), qrExpiresAt: new Date(Date.now() + 5 * MIN), refSeen: false });
        if (r.verdict !== 'PASS') throw new Error('slip_' + r.verdict);
      }
      this.go(o, 'PAID'); this.go(o, 'COMPLETED');
      this.tables.find((x) => x.no === o.table).sid = null;
      this.closeSale(o);
      this.log('ปิดบิล ' + PAY[method], o); this.emit('table', o);
      return o;
    }

    /* ---------- สรุปสำหรับหน้าผู้จัดการ ---------- */
    summary() {
      const live = this.orders.filter((o) => o.status !== 'CANCELLED');
      const served = this.orders.filter((o) => o.mode === 'PAY_FIRST' && o.ts.servedAt);
      const wait = served.length ? served.reduce((a, o) => a + (o.ts.servedAt - o.ts.createdAt), 0) / served.length / MIN : 0;
      const cnt = {};
      live.forEach((o) => o.lines.forEach((l) => { cnt[l.name] = (cnt[l.name] || 0) + l.qty; }));
      const top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 5);
      return {
        sales: this.sales.total, bills: this.sales.bills, byPay: this.sales.byPay, orders: live.length,
        wait, openTables: this.tables.filter((t) => t.sid).length, top,
        kitchen: this.tickets.filter((t) => t.state !== 'READY').length,
        review: this.list(['PAYMENT_REVIEW']).length,
      };
    }

    /* ข้อมูลตัวอย่าง: ปิดการขายแล้วหลายบิล + มีงานค้างทุกจอ */
    seed() {
      this.clear(true);
      const subs = this.subs; this.subs = [];
      const L = (...a) => a.map(([p, k, q]) => line(p, k, q));
      const done = (lines, pay) => {
        const o = this.newOrder(lines);
        if (pay === 'SLIP') { this.choosePay(o.id, 'SLIP'); this.submitSlip(o.id, 'ok'); }
        else if (pay === 'CASH') { this.choosePay(o.id, 'CASH'); this.takeCash(o.id); }
        else { this.gatewayCreate(o.id, pay); this.gatewayResult(o.id, true); }
        return o;
      };
      const all = [
        done(L(['P-SK1', { style: 0 }], ['P-DR2']), 'SLIP'), done(L(['P-SS1', { style: 1, noodle: 1 }]), 'BEAM_QR'),
        done(L(['P-SK3'], ['P-AP1']), 'EDC'), done(L(['P-SK2', { style: 1 }], ['P-DR1']), 'CASH'),
        done(L(['P-SS3', { size: 1 }], ['P-DS1']), 'BEAM_QR'), done(L(['P-SK1'], ['P-SD1', null, 2]), 'SLIP'),
      ];
      all.forEach((o) => { this.tickets.filter((t) => t.oid === o.id).forEach((t) => this.ticketReady(t.id)); this.handOver(o.id); });
      const r1 = done(L(['P-SK4', { style: 0, sauce: 2 }], ['P-DR3']), 'SLIP');
      this.tickets.filter((t) => t.oid === r1.id).forEach((t) => this.ticketReady(t.id));
      done(L(['P-SS2', { style: 1 }]), 'BEAM_QR');
      done(L(['P-SK1', { noodle: 1 }], ['P-DR2']), 'CASH');
      const w = this.newOrder(L(['P-SK3', { style: 1 }])); this.choosePay(w.id, 'SLIP'); this.submitSlip(w.id, 'blur');
      const c = this.newOrder(L(['P-AP2'], ['P-DR5'])); this.choosePay(c.id, 'CASH');
      const t = this.openTable(3, 4); this.addRound(t.id, L(['P-SS1'], ['P-SK1', { style: 1 }], ['P-DR2', null, 2]));
      const n = this.orders.length, base = Date.now();
      this.orders.forEach((o, i) => { const d = (n - i) * 1.1 * MIN; Object.keys(o.ts).forEach((k) => { o.ts[k] -= d; }); });
      this.orders.forEach((o, i) => { if (o.ts.servedAt) { o.ts.readyAt = o.ts.createdAt + (4 + i % 3) * MIN; o.ts.servedAt = o.ts.readyAt + MIN; } });
      this.tickets.forEach((tk) => { const o = this.get(tk.oid); tk.at = o.ts.sentAt || o.ts.createdAt; if (tk.doneAt) tk.doneAt = base - 10 * MIN; });
      this.feed.forEach((f, i) => { f.at = base - i * 50000; });
      this.subs = subs;
      this.emit('reset');
    }
  }
  root.RF = { Engine, MENU, CATS, OPTS, STATIONS, PAY, STATUS_TH, line, menu };
  if (typeof module !== 'undefined') module.exports = root.RF;
})(typeof globalThis !== 'undefined' ? globalThis : window);
