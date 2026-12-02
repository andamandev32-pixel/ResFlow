/* ตัวจำลองหน้าจอ ResFlow — ทุกจอในสไลด์จำลองอ่านข้อมูลชุดเดียวกัน (E) */
const { Engine, MENU, CATS, OPTS, STATIONS, PAY, STATUS_TH, line, menu } = window.RF;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const p2 = (n) => String(n).padStart(2, '0');
const hm = (t, sep = ':') => { const d = new Date(t); return p2(d.getHours()) + sep + p2(d.getMinutes()); };
const thDate = (d, o = { day: 'numeric', month: 'short', year: 'numeric' }) => d.toLocaleDateString('th-TH-u-ca-buddhist', o).replace(/พ\.ศ\.\s*/, '');
const baht = (n) => '฿' + Number(n).toLocaleString('th-TH');
const ago = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m ? m + ' นาที' : 'เมื่อกี้'; };
const div = (c) => { const d = document.createElement('div'); d.className = c; return d; };
const STILL_DATE = '1 ธ.ค. 2569 12:30 น.';

/* ---------- ภาพอาหาร (sprite จาก app/js/cf-kiosk-art.js) ---------- */
document.body.insertAdjacentHTML('afterbegin', ART_SPRITE);
const TINT = { 'C-SUKI': ['#FDEEEC', '#C8452B'], 'C-SUKI-SP': ['#FDF1E8', '#E0662F'], 'C-SIDE': ['#FBF5E6', '#D9B45A'], 'C-APP': ['#F7EFEA', '#C3703C'], 'C-DRINK': ['#E9F4F9', '#3E9BC4'], 'C-DESSERT': ['#FBEEF3', '#C4568B'] };
const ART_C = { sukisoup: '#C8452B', sukidry: '#D98A3A', noodle: '#D9B45A', icedtea: '#C87A2E', soda: '#3E9BC4', plate: '#C3703C', cake: '#C4568B', dinein: '#C8452B', takeaway: '#D9B45A' };
const artKey = (m) => m.art || (/แห้ง/.test(m.name) ? 'sukidry' : CATS.find((c) => c.id === m.cat).art);
function art(m, cls = '', key) {
  const k = key || artKey(m), t = TINT[m.cat] || ['#F2F3F2', '#6B7B73'];
  // รูปจริงจาก app/img/menu (build.mjs ฝังมาใน PHOTO) — ไม่มีรูปค่อยใช้ภาพวาด
  const ph = PHOTO[k === 'dinein' || k === 'takeaway' ? k : m.id];
  if (ph) return `<span class="art photo ${cls}" style="background:${t[0]}"><img src="${ph}" alt="" decoding="async"></span>`;
  return `<span class="art ${cls}" style="background:${t[0]}"><svg viewBox="0 0 120 120" style="--art-a:${ART_C[k] || t[1]}"><use href="#cfa-${k}"/></svg></span>`;
}
/* QR ตัวอย่าง (ลายสุ่มจาก seed ไม่ใช่ QR ที่สแกนได้) */
function qr(seed, cls = 'qr') {
  let h = 2166136261; for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  const rnd = () => ((h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909)) >>> 0) / 4294967296;
  const N = 25, fin = (x, y) => (x < 8 && y < 8) || (x > N - 9 && y < 8) || (x < 8 && y > N - 9);
  let d = '';
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!fin(x, y) && rnd() > 0.52) d += `M${x} ${y}h1v1h-1z`;
  const f = (x, y) => `M${x} ${y}h7v7h-7zM${x + 1} ${y + 1}v5h5v-5zM${x + 2} ${y + 2}h3v3h-3z`;
  return `<svg class="${cls}" viewBox="-1 -1 ${N + 2} ${N + 2}" role="img" aria-label="QR ตัวอย่าง"><rect x="-1" y="-1" width="${N + 2}" height="${N + 2}" fill="#fff"/><path d="${d}${f(0, 0)}${f(N - 7, 0)}${f(0, N - 7)}" fill="#111" fill-rule="evenodd"/></svg>`;
}
const PHONE_SLIP = `<svg viewBox="0 0 120 200" width="100%" height="100%" aria-hidden="true"><rect x="4" y="4" width="112" height="192" rx="16" fill="#3a4148"/><rect x="11" y="16" width="98" height="168" rx="6" fill="#fff"/><rect x="11" y="16" width="98" height="22" rx="6" fill="#06C755"/><circle cx="60" cy="58" r="9" fill="#E8F9EE"/><path d="m55 58 4 4 7-8" fill="none" stroke="#06C755" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="22" y="76" width="76" height="5" rx="2.5" fill="#d1d5db"/><rect x="22" y="87" width="54" height="5" rx="2.5" fill="#e5e7eb"/><rect x="22" y="112" width="52" height="9" rx="3" fill="#111"/><rect x="74" y="142" width="30" height="30" rx="3" fill="none" stroke="#06C755" stroke-width="2.5"/><path fill="#111" d="M78 146h8v8h-8zM92 146h8v8h-8zM78 160h8v8h-8zM89 157h3v3h-3zM94 160h6v3h-6z"/></svg>`;

const E = new Engine();   // ตัวจำลองหลัก ใช้ร่วมกันทุกสไลด์จำลอง
const D = new Engine();   // ข้อมูลตัวอย่างสำหรับภาพประกอบ (ไม่เปลี่ยน)
window.__E = E;

/* ---------- เสียงเรียกคิว (ยังไม่มีไฟล์เสียงที่ร้านอัด จึงใช้เสียงสังเคราะห์ของเครื่อง) ---------- */
const Voice = {
  q: [], playing: false, muted: false, blink: new Set(),
  add(o, text) { this.blink.add(o.id); this.q.push({ o, text }); TVs.forEach((t) => t.draw()); if (!this.playing) this.drain(); },
  async drain() {
    this.playing = true;
    while (this.q.length) {
      const it = this.q.shift();
      sayAll(`กำลังประกาศ: “${it.text}”`);
      await this.speak(it.text, 'th-TH');
      this.blink.delete(it.o.id); TVs.forEach((t) => t.draw());
      sayAll('รอการเรียกคิว');
      await wait(250);
    }
    this.playing = false;
  },
  speak(text, lang) {
    return new Promise((res) => {
      const ss = window.speechSynthesis;
      const vs = ss ? ss.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith(lang.slice(0, 2))) : [];
      const voice = vs.find((v) => /pattara|male|ชาย/i.test(v.name)) || vs[0]; // เสียงผู้ชายถ้าเครื่องมี
      if (this.muted || !ss || !voice) { setTimeout(res, 2600); return; }
      const u = new SpeechSynthesisUtterance(text); u.lang = lang; u.voice = voice; u.rate = lang.startsWith('th') ? 0.8 : 0.95;
      let done = false; const fin = () => { if (!done) { done = true; res(); } };
      u.onend = fin; u.onerror = fin; setTimeout(fin, 9000);
      ss.cancel(); ss.speak(u);
    });
  },
  stop() { this.q = []; this.blink.clear(); try { speechSynthesis.cancel(); } catch (e) {} TVs.forEach((t) => t.draw()); },
  async idle() { while (this.playing || this.q.length) await wait(80); },
};
try { speechSynthesis.getVoices(); } catch (e) {}
const sayAll = (t) => $$('.say span').forEach((s) => { s.textContent = t; });
E.on((type, o, x) => { if (type === 'ready') Voice.add(o, x.say); });

function fit(el, w, iw, ih, node) {
  el.classList.add('fit');
  el.style.width = w + 'px'; el.style.height = Math.round(ih * w / iw) + 'px';
  node.style.zoom = w / iw; // ใช้ zoom เพราะ transform ทำให้ภาพขาดหน้าใน PDF
  el.appendChild(node);
}

/* ---------- จอเรียกคิว ---------- */
const TVs = [];
const REC = MENU.filter((m) => m.rec);
class TV {
  constructor(el, eng, w, still) {
    Object.assign(this, { eng, still, rec: 0 });
    this.n = div('rtv' + (still ? ' still' : ''));
    this.n.innerHTML = `<div class="top"><div class="brand"><img src="${IMG.logo}" alt="สุกี้ช้างเผือก"></div><div class="red"><b>เรียกรับอาหาร</b><span class="dt"></span></div></div>
      <div class="stg"><div class="col"><div class="ch">กำลังจัดเตรียม</div><div class="nums"></div></div><div class="col"><div class="ch ok">พร้อมรับที่เคาน์เตอร์</div><div class="rdy"></div></div><div class="rec"></div></div>
      <div class="tk"><span>ยินดีต้อนรับสู่สุกี้ช้างเผือก · รอเรียกหมายเลขบนจอ แล้วรับอาหารที่เคาน์เตอร์ · ข้อมูลสมมติสำหรับนำเสนอ</span></div>`;
    fit(el, w, 1280, 720, this.n);
    eng.on(() => this.draw()); TVs.push(this); this.draw(); this.clock();
  }
  clock() { const d = new Date(); $('.dt', this.n).textContent = this.still ? STILL_DATE : `${thDate(d, { day: 'numeric', month: 'short' })} ${hm(d)} น.`; }
  draw() {
    const prep = this.eng.list(['SENT_TO_KITCHEN', 'PREPARING'], 'PAY_FIRST').sort((a, b) => a.ts.sentAt - b.ts.sentAt).slice(0, 10);
    const rdy = this.eng.list(['READY'], 'PAY_FIRST').sort((a, b) => b.ts.readyAt - a.ts.readyAt).slice(0, 4);
    $('.nums', this.n).innerHTML = prep.map((o) => `<div>${o.no}</div>`).join('');
    $('.rdy', this.n).innerHTML = rdy.map((o) => `<div class="${!this.still && this.eng === E && Voice.blink.has(o.id) ? 'blink' : ''}">${o.no}</div>`).join('');
    const m = REC[this.rec % REC.length];
    $('.rec', this.n).innerHTML = `<small>เมนูแนะนำ</small>${art(m)}<b>${esc(m.name)}</b><i>${m.price}.-</i>`;
  }
}
setInterval(() => TVs.forEach((t) => { t.clock(); if (!t.still) { t.rec++; t.draw(); } }), 7000);

/* ---------- ใบรับออเดอร์ / สลิป QR โต๊ะ ---------- */
const PAYLINE = { SLIP: 'QR ร้าน · ตรวจสลิปแล้ว', BEAM_QR: 'QR พร้อมเพย์ (Beam)', EDC: 'บัตร / e-wallet', CASH: 'เงินสด · ชำระที่เคาน์เตอร์' };
function receiptHTML(o) {
  const d = new Date(o.ts.createdAt);
  const st = o.status === 'PAYMENT_REVIEW' ? 'รอพนักงานยืนยันสลิป' : o.status === 'WAITING_CASH' ? 'รอชำระที่เคาน์เตอร์' : 'ชำระแล้ว · ' + PAYLINE[o.pay];
  return `<div class="rc"><img src="${IMG.logo}" alt="สุกี้ช้างเผือก"><div class="c" style="font-weight:700;margin-top:4px">ใบรับออเดอร์ · ${o.dining === 'TAKEAWAY' ? 'กลับบ้าน' : 'ทานที่ร้าน'}</div>
    <div class="da"></div><div class="c" style="font-size:13px">หมายเลขคิว</div><div class="nu">${o.no}</div><div class="da"></div>
    ${o.lines.map((l) => `<div class="ln"><span>${l.qty}× ${esc(l.name)}${l.opts.length ? `<small>${esc(l.opts.join(' · '))}</small>` : ''}</span><span>${l.price * l.qty}</span></div>`).join('')}
    <div class="da"></div><div class="tot"><span>รวม</span><span>${baht(o.total)}</span></div><div style="font-size:12.5px;color:#444;margin-top:2px">${st}</div>
    <div class="da"></div><div class="dd"><span>${thDate(d)}</span><span>${hm(d)} น.</span></div><div class="c" style="font-size:12.5px;margin-top:6px">รอเรียกหมายเลขที่จอ แล้วรับที่เคาน์เตอร์</div></div>`;
}
function vqrHTML(o) {
  const d = new Date(o.ts.createdAt);
  return `<div class="vq"><img src="${IMG.logo}" alt="สุกี้ช้างเผือก"><div class="da"></div><div class="tn2">โต๊ะ ${o.table} · ${o.guests} ท่าน</div>${qr(o.token)}
    <div class="c" style="font-weight:700">สแกนเพื่อสั่งอาหารและดูบิล</div><div class="c" style="font-size:12.5px;color:#444">สลิปนี้ใช้ได้ 1 ครั้งต่อ 1 บิล · ปิดบิลแล้วใช้ไม่ได้</div>
    <div class="da"></div><div class="dd"><span>${thDate(d)}</span><span>${hm(d)} น.</span></div></div>`;
}
const SAMPLE = { no: 'A012', dining: 'DINE_IN', pay: 'SLIP', status: 'SENT_TO_KITCHEN', total: 0, lines: [line('P-SK3', { style: 0, sauce: 1 }), line('P-DR2')], ts: { createdAt: new Date(2026, 11, 1, 12, 28).getTime() } };
SAMPLE.total = SAMPLE.lines.reduce((a, l) => a + l.price, 0);
function mountPaper(el, w, html, base = 300) { const n = div(''); n.innerHTML = html; n.style.zoom = w / base; n.style.width = base + 'px'; el.appendChild(n); }

/* ---------- ตู้สั่งอาหาร ---------- */
const K = {};
class Kiosk {
  constructor(el, eng, w, o = {}) {
    Object.assign(this, { eng, o, screen: o.screen || 'attract', cat: 'C-SUKI', cart: [], item: null, oid: null, track: null, dining: 'DINE_IN', slipState: 'wait', edcFail: false, subs: [], busy: false });
    this.n = div('rk'); fit(el, w, 768, 1024, this.n);
    if (o.static) this.sample();
    this.draw();
    if (!o.static) {
      this.n.addEventListener('click', (e) => this.click(e));
      eng.on((t, ord) => { if (t === 'reset') { this.track = null; this.reset(); } else if (ord && ord.id === this.oid) this.changed(); });
      setInterval(() => { if (this.screen === 'beamqr') { const v = $('.tmv', this.n), od = this.order; if (v && od && od.gw) { const s = Math.max(0, Math.round((od.gw.exp - Date.now()) / 1000)); v.textContent = `${Math.floor(s / 60)}:${p2(s % 60)}`; } } }, 1000);
    }
  }
  sample() {
    this.cart = [line('P-SK3', { style: 0, sauce: 1 }), line('P-DR2')];
    this.item = { pid: 'P-SK3', pick: { style: 0, noodle: 0, sauce: 1, size: 0 }, qty: 1 };
    this.fake = SAMPLE;
  }
  get order() { return this.oid ? this.eng.get(this.oid) : this.fake || null; }
  onChange(f) { this.subs.push(f); }
  changed() { this.subs.forEach((f) => f(this)); }
  set(s) { this.screen = s; this.draw(); this.changed(); }
  after(ms) { clearTimeout(this.it); this.it = setTimeout(() => this.reset(), ms); }
  reset() { clearTimeout(this.it); Object.assign(this, { cart: [], oid: null, item: null, slipState: 'wait', edcFail: false, busy: false }); this.set('attract'); }
  total() { return this.cart.reduce((a, l) => a + l.price * l.qty, 0); }
  draw() {
    const s = this.screen, o = this.order, off = this.o.static ? ' tabindex="-1"' : '';
    const B = (attrs, inner, cls = '') => `<button class="${cls}"${off} ${attrs}>${inner}</button>`;
    const back = (to) => B(`data-to="${to}"`, '‹ กลับ', 'back');
    let h = '';
    if (s === 'attract') {
      h = `<div class="att">${art(menu('P-SK1'), '', 'sukisoup')}<h2>สั่งเอง จ่ายเอง<br>ไม่ต้องต่อคิวสั่ง</h2>${B('data-act="start"', 'แตะเพื่อสั่งอาหาร', 'big')}<div class="sub">เมนูและราคาเป็นข้อมูลสมมติ</div></div>`;
    } else if (s === 'dining') {
      h = back('attract') + `<div class="ttl" style="margin-top:70px">ทานที่ร้าน หรือ สั่งกลับบ้าน?</div><div class="two">
        ${B('data-act="dine" data-v="DINE_IN"', art({ cat: 'C-SUKI' }, '', 'dinein') + 'ทานที่ร้าน', 'tile')}${B('data-act="dine" data-v="TAKEAWAY"', art({ cat: 'C-SIDE' }, '', 'takeaway') + 'กลับบ้าน', 'tile')}</div>`;
    } else if (s === 'menu') {
      const items = MENU.filter((m) => m.cat === this.cat).slice(0, 6), n = this.cart.reduce((a, l) => a + l.qty, 0);
      h = `<div class="cats">${CATS.map((c) => B(`data-cat="${c.id}"`, c.name, c.id === this.cat ? 'on' : '')).join('')}</div>
        <div class="grid">${items.map((m) => `<button class="card"${off} data-pid="${m.id}"${m.soldOut ? ' disabled' : ''}>${art(m)}<b>${esc(m.name)}</b>${m.soldOut ? '<span class="so">หมดชั่วคราว</span>' : `<i>${m.price}.-</i>`}</button>`).join('')}</div>
        <div class="cbar">${ic('shopping-cart')}<span>ตะกร้า ${n} รายการ</span><b>${baht(this.total())}</b>${B(`data-act="cart"${n ? '' : ' disabled'}`, 'ดูตะกร้า ›')}</div>`;
    } else if (s === 'item') {
      const it = this.item, m = menu(it.pid), l = line(it.pid, it.pick, it.qty), suki = /C-SUKI/.test(m.cat);
      h = back('menu') + `<div class="it">${art(m)}<div><h2>${esc(m.name)}</h2><div class="pr">${l.price}.-</div></div></div>
        ${suki ? OPTS.map((g) => `<div class="og"><div class="gn">${g.name}${g.req ? '<small>ต้องเลือก</small>' : ''}</div><div class="ch">${g.ch.map((c, i) => B(`data-g="${g.id}" data-v="${i}"`, c[0] + (c[1] ? ` +${c[1]}` : ''), (it.pick[g.id] ?? (g.def || 0)) === i ? 'on' : '')).join('')}</div></div>`).join('') : ''}
        <div class="qty">${B('data-q="-1"', '−')}<span class="tn">${it.qty}</span>${B('data-q="1"', '+')}</div>
        <div class="foot">${B('data-act="add"', `ใส่ตะกร้า ${baht(l.price * it.qty)}`, 'big')}</div>`;
    } else if (s === 'cart') {
      h = back('menu') + `<div class="ttl" style="margin-top:56px">ตะกร้าของคุณ</div><div class="cl">${this.cart.map((l) => `<div class="ln"><b>${l.qty}× ${esc(l.name)}${l.opts.length ? `<small>${esc(l.opts.join(' · '))}</small>` : ''}</b><i>${baht(l.price * l.qty)}</i></div>`).join('')}</div>
        <div class="tot"><span>รวมทั้งหมด</span><span>${baht(this.total())}</span></div><div class="foot">${B('data-act="more"', 'สั่งเพิ่ม', 'ghost')}${B('data-act="checkout"', 'ชำระเงิน ›', 'big')}</div>`;
    } else if (s === 'pay') {
      const again = o && o.status === 'WAITING_PAYMENT';
      const P = this.o.pay === 'slip'
        ? [['SLIP', 'qr-code', 'QR พร้อมเพย์ (ร้าน)', 'สแกนจ่ายด้วยมือถือ แล้วยื่นสลิปที่กล้อง'], ['CASH', 'banknote', 'เงินสด', 'ชำระที่เคาน์เตอร์']]
        : [['BEAM_QR', 'qr-code', 'QR พร้อมเพย์', 'สแกนจ่าย ระบบยืนยันเอง'], ['EDC', 'credit-card', 'บัตร / e-wallet', 'แตะบัตรที่เครื่องข้างจอ'], ['CASH', 'banknote', 'เงินสด', 'ชำระที่เคาน์เตอร์']];
      h = (again ? '' : back('cart')) + `<div class="ttl" style="margin-top:56px">เลือกวิธีชำระ</div><div class="amt" style="text-align:center">${baht(o && again ? o.total : this.total())}</div>
        <div class="pm">${P.filter((p) => !(again && p[0] === 'CASH')).map((p) => B(`data-pay="${p[0]}"`, `<span class="pi">${ic(p[1])}</span><span><b>${p[2]}</b><small>${p[3]}</small></span>`)).join('')}</div>
        ${again ? '<div class="msg warn">' + ic('info') + '<span>ออเดอร์นี้รอชำระอยู่ เลือกวิธีใหม่ได้เลย</span></div>' : ''}`;
    } else if (s === 'shopqr') {
      const fail = this.slipState === 'fail' && o.slip;
      h = `<div class="ttl" style="margin:8px 0 12px">สแกนจ่ายด้วยแอปธนาคาร</div><div class="qrb">${qr('shop-promptpay')}<div class="sub">พร้อมเพย์ของร้าน · สุกี้ช้างเผือก</div><div class="amt">${baht(o.total)}</div></div>
        ${fail ? `<div class="msg bad">${ic('circle-x')}<span><b>สลิปไม่ผ่าน</b><ul>${o.slip.checks.filter((c) => c.level === 'FAIL').map((c) => `<li>${esc(c.msg)}</li>`).join('')}</ul></span></div>
          <div class="foot" style="margin-top:14px">${B('data-act="cancel"', 'ยกเลิกออเดอร์', 'ghost')}${B('data-act="retry"', 'ยื่นสลิปใหม่', 'big')}</div>`
        : `<div class="cam"><span class="ph">${PHONE_SLIP}</span><span><b>โอนแล้ว ยกสลิปให้กล้องใต้จออ่าน</b><small>ระบบตรวจยอดเงิน เวลาโอน และเลขอ้างอิงซ้ำ</small></span></div>`}
        ${this.slipState === 'check' ? `<div class="ov"><div class="spin"></div><div class="pt">กำลังตรวจสลิป...</div><div class="ps">ใช้กฎตรวจสลิปชุดเดียวกับระบบจริง</div></div>` : ''}`;
    } else if (s === 'beamqr') {
      h = `<div class="ttl" style="margin:16px 0 14px">สแกนจ่าย ระบบยืนยันเอง</div><div class="qrb">${qr('beam-' + (o && o.id))}<div class="amt">${baht(o.total)}</div>
        <div class="tm">${ic('timer')}QR หมดอายุใน <b class="tmv">5:00</b></div><div class="tm"><span class="spin sm"></span>รอยืนยันจากธนาคาร</div></div>
        <div class="msg warn" style="margin-top:22px">${ic('info')}<span>QR นี้สร้างใหม่ทุกออเดอร์ ยอดเงินฝังอยู่ใน QR ไม่ต้องตรวจสลิป</span></div>`;
    } else if (s === 'edc') {
      h = `<div class="ttl" style="margin-top:36px">แตะบัตรที่เครื่องข้างจอ</div><div class="tap">${ic('credit-card')}</div><div class="amt" style="text-align:center">${baht(o.total)}</div>
        <div class="sub">รองรับบัตรเครดิต เดบิต และ e-wallet</div>
        ${this.edcFail ? `<div class="msg bad">${ic('circle-x')}<span><b>บัตรไม่ผ่าน</b><br>กรุณาลองใหม่ หรือเลือกวิธีชำระอื่น</span></div><div class="foot" style="margin-top:14px">${B('data-act="repay"', 'เลือกวิธีชำระใหม่', 'big')}</div>`
        : '<div class="tm" style="justify-content:center;margin-top:26px"><span class="spin sm"></span>รอผลจากเครื่อง</div>'}`;
    }
    const ov = (cls, icon, title, body) => `<div class="ov"><div class="okc ${cls}">${ic(icon)}</div><div class="pt">${title}</div>${o ? `<div class="ps">หมายเลขของคุณ</div><div class="pn">${o.no}</div>` : ''}<div class="ps">${body}</div></div>`;
    if (s === 'done') h += ov('', 'check', 'ชำระเงินแล้ว', 'ออเดอร์เข้าครัวแล้ว รอเรียกหมายเลขที่จอ แล้วรับอาหารที่เคาน์เตอร์');
    if (s === 'review') h += ov('w', 'hourglass', 'ส่งสลิปให้พนักงานตรวจ', 'สลิปอ่านไม่ชัด พนักงานยืนยันให้ภายในไม่กี่วินาที ออเดอร์เข้าครัวทันทีที่ยืนยัน');
    if (s === 'cash') h += ov('', 'banknote', 'ชำระที่เคาน์เตอร์', 'แจ้งหมายเลขนี้กับแคชเชียร์ ชำระแล้วออเดอร์เข้าครัวทันที');
    if (s === 'expired') h += `<div class="ov"><div class="okc bad">${ic('x')}</div><div class="pt">QR หมดเวลา</div><div class="ps">ออเดอร์ถูกยกเลิกอัตโนมัติ ไม่มีรายการเข้าครัว</div></div>`;
    if (s === 'cancelled') h += `<div class="ov"><div class="okc bad">${ic('x')}</div><div class="pt">ยกเลิกออเดอร์แล้ว</div></div>`;
    this.n.innerHTML = `<div class="kh"><img src="${IMG.logo}" alt="สุกี้ช้างเผือก"><div class="lg"><span class="on">TH</span><span>EN</span></div></div><div class="km">${h}</div>`;
  }
  click(e) {
    const b = e.target.closest('button'); if (!b || this.busy) return;
    const d = b.dataset;
    if (d.to) return this.set(d.to);
    if (d.act === 'start') return this.set('dining');
    if (d.act === 'dine') { this.dining = d.v; return this.set('menu'); }
    if (d.cat) { this.cat = d.cat; return this.draw(); }
    if (d.pid) { this.item = { pid: d.pid, pick: {}, qty: 1 }; return this.set('item'); }
    if (d.g) { this.item.pick[d.g] = +d.v; return this.draw(); }
    if (d.q) { this.item.qty = Math.max(1, this.item.qty + +d.q); return this.draw(); }
    if (d.act === 'add') { this.cart.push(line(this.item.pid, this.item.pick, this.item.qty)); return this.set('menu'); }
    if (d.act === 'cart') return this.set('cart');
    if (d.act === 'more') return this.set('menu');
    if (d.act === 'checkout') return this.set('pay');
    if (d.act === 'retry') { this.slipState = 'wait'; this.draw(); return this.changed(); }
    if (d.act === 'repay') { this.edcFail = false; return this.set('pay'); }
    if (d.act === 'cancel') { this.eng.cancel(this.oid); this.set('cancelled'); return this.after(2500); }
    if (d.pay) this.payWith(d.pay);
  }
  payWith(m) {
    let o = this.oid && this.eng.get(this.oid);
    if (!o || o.status === 'CANCELLED') { o = this.eng.newOrder(this.cart.slice(), this.dining); this.oid = o.id; this.track = o.id; }
    if (m === 'CASH') { this.eng.choosePay(o.id, 'CASH'); this.receipt(o); this.set('cash'); this.after(7000); }
    else if (m === 'SLIP') { this.eng.choosePay(o.id, 'SLIP'); this.slipState = 'wait'; this.set('shopqr'); }
    else {
      this.edcFail = false; this.eng.gatewayCreate(o.id, m); this.set(m === 'EDC' ? 'edc' : 'beamqr');
      setTimeout(() => { if (o.gw && o.gw.state === 'PENDING' && o.gw.step < 2) this.eng.gatewayStep(o.id, 2); }, 500);
    }
  }
  async slip(kind) {
    const o = this.order; if (!o || this.screen !== 'shopqr' || this.busy) return;
    this.busy = true; this.slipState = 'check'; this.draw(); this.changed();
    await wait(1300);
    const r = this.eng.submitSlip(o.id, kind); this.busy = false;
    if (r.verdict === 'PASS') { this.receipt(o); this.set('done'); this.after(7000); }
    else if (r.verdict === 'WARN') { this.receipt(o); this.set('review'); this.after(7000); }
    else { this.slipState = 'fail'; this.draw(); this.changed(); }
  }
  async gwPay(ok) {
    const o = this.order; if (!o || !o.gw || o.gw.state !== 'PENDING' || this.busy) return;
    this.busy = true; this.eng.gatewayStep(o.id, 3); await wait(650);
    if (ok) { this.eng.gatewayStep(o.id, 4); await wait(650); this.eng.gatewayResult(o.id, true); this.busy = false; this.receipt(o); this.set('done'); this.after(7000); }
    else { this.eng.gatewayResult(o.id, false); this.busy = false; this.edcFail = true; this.draw(); this.changed(); }
  }
  gwExpire() { const o = this.order; if (!o || !o.gw || o.gw.state !== 'PENDING') return; this.eng.gatewayExpire(o.id); this.set('expired'); this.after(3500); }
  receipt(o) { if (this.o.onReceipt) this.o.onReceipt(o); }
}

/* ---------- มือถือลูกค้า: แอปธนาคาร ---------- */
class Bank {
  constructor(el, k, w) {
    Object.assign(this, { k, kind: 'ok', paidOid: null, scanOid: null });
    this.n = div('bk'); fit(el, w, 300, 600, this.n);
    this.n.addEventListener('click', (e) => this.click(e));
    k.onChange(() => this.draw()); k.eng.on(() => this.draw()); this.draw();
  }
  draw() {
    const k = this.k, o = k.oid && k.order;
    let b;
    if (o && k.screen === 'shopqr') {
      if (this.paidOid !== o.id) b = `<div class="to"><small>โอนเงินพร้อมเพย์ไปที่</small><b>สุกี้ช้างเผือก (บัญชีร้าน)</b></div><div class="am">${baht(o.total)}</div><button class="pb" data-a="transfer">ยืนยันโอนเงิน</button><div class="lb2" style="text-align:center">สแกน QR บนจอตู้แล้ว</div>`;
      else {
        const amt = this.kind === 'amount' ? o.total - 20 : o.total, ref = this.kind === 'dup' ? 'ซ้ำกับสลิปเก่า' : '014SIM…' + String(o.id).padStart(4, '0');
        b = `<div class="slp ${this.kind === 'blur' ? 'blur' : ''}"><div class="sh">${ic('circle-check-big')}โอนเงินสำเร็จ</div><div class="sb"><span>ถึง</span><b>สุกี้ช้างเผือก</b><span>จำนวนเงิน</span><b>${baht(amt)}</b><span>เวลา</span><b>${hm(Date.now())} น.</b><span>เลขอ้างอิง</span><b>${ref}</b></div></div>
          <div class="lb2">เลือกสลิปที่จะยื่น (สำหรับสาธิต)</div><div class="kinds">${[['ok', 'สลิปถูกต้อง'], ['amount', 'ยอดไม่ตรง'], ['dup', 'สลิปซ้ำ'], ['blur', 'ภาพไม่ชัด']].map(([v, t]) => `<button data-kind="${v}" class="${this.kind === v ? 'on' : ''}">${t}</button>`).join('')}</div>
          <button class="pb g" data-a="submit"${k.slipState === 'check' ? ' disabled' : ''}>${ic('scan-line')} ยื่นสลิปให้กล้องตู้</button>
          ${k.slipState === 'fail' ? '<div class="lb2" style="color:#B42318">ตู้แจ้งไม่ผ่าน ลองเลือกสลิปถูกต้องแล้วยื่นใหม่</div>' : ''}`;
      }
    } else if (o && k.screen === 'beamqr' && o.gw && o.gw.state === 'PENDING') {
      if (this.scanOid !== o.id) b = `<div class="idle"><span class="ic">${ic('scan-line')}</span>QR บนจอตู้พร้อมแล้ว<button class="pb" data-a="scan" style="width:auto;padding:12px 22px">สแกน QR บนจอตู้</button></div>`;
      else b = `<div class="to"><small>จ่ายให้</small><b>สุกี้ช้างเผือก · ผ่าน Beam</b></div><div class="am">${baht(o.total)}</div><div class="lb2" style="text-align:center">ยอดเงินมากับ QR แก้ไม่ได้</div>
        <button class="pb g" data-a="pay"${k.busy ? ' disabled' : ''}>ยืนยันจ่าย</button><button class="pb o" data-a="nopay">ไม่จ่าย (ปล่อยให้ QR หมดเวลา)</button>`;
    } else if (o && k.screen === 'done' && ['SLIP', 'BEAM_QR'].includes(o.pay)) {
      b = `<div class="idle"><span class="ic" style="color:#047A33">${ic('circle-check-big')}</span><b style="color:#111;font-size:18px">ชำระเงินสำเร็จ</b>${baht(o.total)} · สุกี้ช้างเผือก</div>`;
    } else b = `<div class="idle"><span class="ic">${ic('smartphone')}</span><b style="color:#111">รอสแกน QR จากตู้</b>เลือกชำระด้วย QR พร้อมเพย์ที่ตู้ก่อน</div>`;
    this.n.innerHTML = `<div class="bh">${ic('landmark')}แอปธนาคาร (ตัวอย่าง)</div><div class="bb2">${b}</div>`;
  }
  click(e) {
    const b = e.target.closest('button'); if (!b) return;
    const o = this.k.order, d = b.dataset;
    if (d.a === 'transfer') { this.paidOid = o.id; this.kind = 'ok'; }
    else if (d.kind) this.kind = d.kind;
    else if (d.a === 'submit') return this.k.slip(this.kind);
    else if (d.a === 'scan') this.scanOid = o.id;
    else if (d.a === 'pay') return this.k.gwPay(true);
    else if (d.a === 'nopay') return this.k.gwExpire();
    this.draw();
  }
}

/* ---------- เครื่อง EDC / Beam Bolt ---------- */
class Edc {
  constructor(el, k, w) {
    this.k = k; this.n = div('ed'); fit(el, w, 300, 600, this.n);
    this.n.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && !b.disabled) k.gwPay(b.dataset.a === 'ok'); });
    k.onChange(() => this.draw()); k.eng.on(() => this.draw()); this.draw();
  }
  draw() {
    const k = this.k, o = k.oid && k.order, pend = o && o.gw && o.gw.kind === 'EDC' && o.gw.state === 'PENDING' && k.screen === 'edc' && !k.busy;
    let s;
    if (pend) s = `<span class="ic">${ic('credit-card')}</span><b>แตะบัตร หรือสแกน</b><span class="am">${baht(o.total)}</span><small>ยอดส่งมาจากตู้อัตโนมัติ</small>`;
    else if (o && k.screen === 'edc' && k.busy) s = `<span class="ic">${ic('loader')}</span><b>กำลังติดต่อธนาคาร</b>`;
    else if (o && k.screen === 'edc' && k.edcFail) s = `<span class="ic bad">${ic('circle-x')}</span><b>ไม่อนุมัติ</b><small>ตู้ให้ลูกค้าเลือกวิธีใหม่</small>`;
    else if (o && k.screen === 'done' && o.pay === 'EDC') s = `<span class="ic ok">${ic('circle-check-big')}</span><b>อนุมัติ</b><span class="am">${baht(o.total)}</span>`;
    else s = `<span class="ic">${ic('credit-card')}</span><b>พร้อมรับยอด</b><small>เลือก “บัตร / e-wallet” ที่ตู้</small>`;
    this.n.innerHTML = `<div class="brand2">เครื่อง EDC / Beam Bolt</div><div class="scr">${s}</div><div class="keys"><button class="k1" data-a="ok"${pend ? '' : ' disabled'}>แตะบัตร</button><button class="k2" data-a="no"${pend ? '' : ' disabled'}>บัตรถูกปฏิเสธ</button></div><div class="slot"></div>`;
  }
}

/* ---------- จอครัว ---------- */
class KDS {
  constructor(el, eng, w, o) {
    Object.assign(this, { eng, o, st: 'ALL' });
    this.n = div('kd'); this.n.style.width = o.bw + 'px'; this.n.style.height = o.bh + 'px';
    fit(el, w, o.bw, o.bh, this.n);
    this.n.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b || o.static) return;
      if (b.dataset.st) { this.st = b.dataset.st; this.draw(); }
      if (b.dataset.t) { eng.ticketReady(+b.dataset.t); setTimeout(() => this.draw(), 2600); }
    });
    eng.on(() => { this.draw(); clearTimeout(this.rt); this.rt = setTimeout(() => this.draw(), 2600); }); setInterval(() => this.draw(), 30000); this.draw();
  }
  draw() {
    const now = Date.now(), all = this.eng.tickets.filter((t) => t.state !== 'READY' || now - t.doneAt < 2500);
    const l = all.filter((t) => this.st === 'ALL' || t.station === this.st).sort((a, b) => a.at - b.at);
    const cnt = (s) => this.eng.tickets.filter((t) => t.state !== 'READY' && (s === 'ALL' || t.station === s)).length;
    const show = l.slice(0, this.o.max);
    this.n.innerHTML = `<div class="hd2"><b>${ic('chef-hat')}จอครัว</b>${[['ALL', 'ทั้งหมด'], ...Object.entries(STATIONS)].map(([k, v]) => `<button data-st="${k}" class="${k === this.st ? 'on' : ''}">${v} ${cnt(k)}</button>`).join('')}</div>
      <div class="gr" style="grid-template-columns:repeat(${this.o.cols},1fr)">${show.map((t) => {
        const done = t.state === 'READY', late = !done && now - t.at > 10 * 60000;
        return `<div class="tc ${done ? 'done' : late ? 'late' : ''}"><div class="t1"><b>${esc(t.label)}</b><span>${ago(t.at)}</span></div><div class="st">${STATIONS[t.station]}${late ? ' · รอนาน' : ''}</div>
          <div class="ls">${t.lines.map((x) => `<div>${x.qty}× ${esc(x.name)}${x.opts.length ? `<small>${esc(x.opts.join(' · '))}</small>` : ''}</div>`).join('')}</div>
          <button data-t="${t.id}"${done || this.o.static ? ' tabindex="-1"' : ''}>${ic(done ? 'check' : 'bell-ring')}${done ? 'พร้อมแล้ว' : 'พร้อมเสิร์ฟ'}</button></div>`;
      }).join('') || '<div class="em">ยังไม่มีออเดอร์ในครัว · ออเดอร์เข้าครัวเมื่อชำระแล้วเท่านั้น</div>'}${l.length > show.length ? `<div class="more">อีก ${l.length - show.length} ใบ</div>` : ''}</div>`;
  }
}

/* ---------- แคชเชียร์ ---------- */
class Cashier {
  constructor(el, eng, w, o) {
    Object.assign(this, { eng, o, tab: o.tables ? 'bill' : 'review', method: 'SLIP' });
    this.n = div('cs'); this.n.style.width = o.bw + 'px'; this.n.style.height = o.bh + 'px';
    fit(el, w, o.bw, o.bh, this.n);
    this.n.addEventListener('click', (e) => this.click(e));
    eng.on((t, ord) => {
      if (t === 'reset') this.tab = o.tables ? 'bill' : 'review';
      else if (ord && ord.mode === 'PAY_FIRST' && !o.tables) {
        if (ord.status === 'PAYMENT_REVIEW') this.tab = 'review'; else if (ord.status === 'WAITING_CASH') this.tab = 'cash'; else if (t === 'ready') this.tab = 'ready';
      } else if (o.tables && ord && ord.status === 'BILL_REQUESTED') this.tab = 'bill';
      this.draw();
    });
    this.draw();
  }
  tabs() {
    const T = [['cash', 'รอรับเงินสด', this.eng.list(['WAITING_CASH'], 'PAY_FIRST')], ['review', 'ตรวจสลิป', this.eng.list(['PAYMENT_REVIEW'])], ['ready', 'พร้อมส่งมอบ', this.eng.list(['READY'], 'PAY_FIRST')]];
    if (this.o.tables) T.push(['bill', 'ปิดบิลโต๊ะ', this.eng.list(['BILL_REQUESTED', 'OPEN_TAB'], 'OPEN_TABLE')]);
    return T;
  }
  draw() {
    const T = this.tabs(), cur = T.find((t) => t[0] === this.tab) || T[0], off = this.o.static ? ' tabindex="-1"' : '';
    const rows = cur[2].slice(0, this.o.max || 4).map((o) => {
      if (this.tab === 'cash') return `<div class="rw"><span class="no">${o.no}</span><span class="inf"><b>${baht(o.total)}</b><small>${o.lines.map((l) => l.name).join(', ')}</small></span><button class="bp" data-cash="${o.id}"${off}>รับเงิน</button></div>`;
      if (this.tab === 'review') return `<div class="rw"><span class="thumb"><i></i></span><span class="no">${o.no}</span><span class="inf"><b>${baht(o.total)}</b><small class="warn">${esc((o.slip ? o.slip.checks.filter((c) => c.level !== 'PASS').map((c) => c.msg) : []).join(' · ') || 'รอตรวจ')}</small></span><button class="bp" data-ok="${o.id}"${off}>ยืนยัน</button><button class="bx" data-no="${o.id}"${off}>ปฏิเสธ</button></div>`;
      if (this.tab === 'ready') return `<div class="rw"><span class="no">${o.no}</span><span class="inf"><b>พร้อมรับ</b><small>${o.lines.map((l) => l.name).join(', ')}</small></span><button class="bb" data-hand="${o.id}"${off}>ส่งมอบแล้ว</button></div>`;
      const req = o.status === 'BILL_REQUESTED';
      return `<div class="rw"><span class="no" style="font-size:14px">โต๊ะ ${o.table}</span><span class="inf"><b>${baht(o.total)}</b><small>${o.rounds} รอบ · ${req ? 'ขอเช็คบิลแล้ว' : 'ยังสั่งอยู่'}</small></span>
        ${req ? `<span class="pk">${[['SLIP', 'ตรวจสลิป'], ['BEAM_QR', 'Gateway'], ['CASH', 'เงินสด']].map(([v, t]) => `<button data-m="${v}" class="${this.method === v ? 'on' : ''}"${off}>${t}</button>`).join('')}</span>` : ''}<button class="bp" data-close="${o.id}"${req ? '' : ' disabled'}${off}>ปิดบิล</button></div>`;
    }).join('');
    this.n.innerHTML = `<div class="tabs2">${T.map((t) => `<button data-tab="${t[0]}" class="${t[0] === this.tab ? 'on' : ''}"${off}>${t[1]}${t[2].length ? `<i>${t[2].length}</i>` : ''}</button>`).join('')}</div>
      <div class="ls">${rows || `<div class="em">ไม่มีรายการ${this.tab === 'review' ? ' · สลิปที่ระบบตรวจผ่านเอง ไม่ต้องมาที่นี่' : ''}</div>`}</div>${this.msg ? `<div class="toast2">${esc(this.msg)}</div>` : ''}`;
  }
  toast(m) { this.msg = m; this.draw(); clearTimeout(this.tt); this.tt = setTimeout(() => { this.msg = ''; this.draw(); }, 2400); }
  click(e) {
    const b = e.target.closest('button'); if (!b || b.disabled || this.o.static) return;
    const d = b.dataset, E2 = this.eng;
    if (d.tab) { this.tab = d.tab; this.draw(); }
    else if (d.cash) E2.takeCash(+d.cash);
    else if (d.ok) E2.approveSlip(+d.ok);
    else if (d.no) E2.rejectSlip(+d.no);
    else if (d.hand) E2.handOver(+d.hand);
    else if (d.m) { this.method = d.m; this.draw(); }
    else if (d.close) { const o = E2.closeBill(+d.close, this.method); this.toast(`ปิดบิลโต๊ะ ${o.table} · ตัดยอด ${baht(o.total)}`); }
  }
}

/* ---------- ผังโต๊ะ (แท็บเล็ตพนักงาน) และมือถือลูกค้าที่โต๊ะ ---------- */
const TB = { sel: 5, guests: 2, sid: null, subs: [], set(k, v) { this[k] = v; this.subs.forEach((f) => f()); } };
class Tables {
  constructor(el, eng, w, o) {
    Object.assign(this, { eng, o });
    this.n = div('tl'); this.n.style.width = o.bw + 'px'; this.n.style.height = o.bh + 'px';
    fit(el, w, o.bw, o.bh, this.n);
    this.n.addEventListener('click', (e) => this.click(e));
    eng.on(() => this.draw()); TB.subs.push(() => this.draw()); this.draw();
  }
  draw() {
    const e = this.eng, t = e.tables.find((x) => x.no === TB.sel), bill = t && t.sid && e.get(t.sid);
    this.n.innerHTML = `<div class="hd2"><b>ผังโต๊ะ · ชั้น 1</b><span class="lg2"><span><i style="background:#DFDFDF"></i>ว่าง</span><span><i style="background:#3579EA"></i>มีลูกค้า</span><span><i style="background:#F0C040"></i>ขอเช็คบิล</span></span></div>
      <div class="gr">${e.tables.map((x) => {
        const o = x.sid && e.get(x.sid), cls = !o ? '' : o.status === 'BILL_REQUESTED' ? 'bill' : 'busy';
        return `<button class="tt ${cls}${x.no === TB.sel ? ' sel' : ''}" data-t="${x.no}"><b>โต๊ะ ${x.no}</b><span>${!o ? 'ว่าง' : o.status === 'BILL_REQUESTED' ? 'ขอเช็คบิล' : 'มีลูกค้า'}</span><small>${o ? `${o.guests} ท่าน · รอบ ${o.rounds} · ${baht(o.total)}` : `${x.seats} ที่นั่ง`}</small></button>`;
      }).join('')}</div>
      <div class="ft2">${bill ? `<span>โต๊ะ ${t.no} · ${bill.guests} ท่าน · ${STATUS_TH[bill.status]}</span><span class="mut" style="flex:none">สลิป QR พิมพ์แล้ว</span>`
        : `<span>โต๊ะ ${TB.sel} ว่าง</span><span class="st2">จำนวนคน<button data-g="-1">−</button><b class="tn">${TB.guests}</b><button data-g="1">+</button></span><button class="go2" data-open="1">เปิดโต๊ะ พิมพ์สลิป QR</button>`}</div>`;
  }
  click(e) {
    const b = e.target.closest('button'); if (!b) return;
    const d = b.dataset, eng = this.eng;
    if (d.t) { const t = eng.tables.find((x) => x.no === +d.t); TB.set('sel', +d.t); if (t.sid) TB.set('sid', t.sid); }
    else if (d.g) TB.set('guests', Math.min(8, Math.max(1, TB.guests + +d.g)));
    else if (d.open) { const o = eng.openTable(TB.sel, TB.guests); TB.set('sid', o.id); dropPaper('#vtray', vqrHTML(o), 120); }
  }
}
const QUICK = ['P-SK1', 'P-SK3', 'P-SS1', 'P-AP1', 'P-DR2', 'P-DS1'];
class TPhone {
  constructor(el, eng, w) {
    Object.assign(this, { eng, tab: 'menu', cart: {} });
    this.n = div('tp'); fit(el, w, 300, 600, this.n);
    this.n.addEventListener('click', (e) => this.click(e));
    eng.on(() => this.draw()); TB.subs.push(() => { this.cart = {}; this.tab = 'menu'; this.draw(); }); this.draw();
  }
  get bill() { return TB.sid && this.eng.get(TB.sid); }
  draw() {
    const o = this.bill;
    if (!o) { this.n.innerHTML = `<div class="th"><b>สั่งอาหารที่โต๊ะ</b><small>มือถือลูกค้า</small></div><div class="idle"><span class="ic">${ic('scan-line')}</span><b style="color:#111">สแกน QR จากสลิปที่โต๊ะ</b>พนักงานเปิดโต๊ะแล้วสลิปจะพิมพ์ออกมา</div>`; return; }
    const closed = o.status === 'COMPLETED', req = o.status === 'BILL_REQUESTED';
    const n = Object.values(this.cart).reduce((a, b) => a + b, 0), sum = Object.entries(this.cart).reduce((a, [p, q]) => a + menu(p).price * q, 0);
    let body, foot = '';
    if (closed) body = `<div class="idle"><span class="ic" style="color:#047A33">${ic('circle-check-big')}</span><b style="color:#111">ปิดบิลแล้ว ขอบคุณครับ</b>สลิปนี้ใช้สั่งต่อไม่ได้แล้ว</div>`;
    else if (this.tab === 'menu' && !req) {
      body = QUICK.map((p) => { const m = menu(p), q = this.cart[p] || 0; return `<div class="mi">${art(m)}<b>${esc(m.name)}</b><i>${m.price}</i>${q ? `<span class="q">${q}</span>` : ''}<button data-add="${p}" aria-label="เพิ่ม ${esc(m.name)}">+</button></div>`; }).join('');
      foot = `<button class="pb" data-send="1"${n ? '' : ' disabled'}>ส่งรอบนี้ · ${n} รายการ · ${baht(sum)}</button>`;
    } else {
      const rounds = [...new Set(o.lines.map((l) => l.round))];
      body = rounds.map((r) => { const ls = o.lines.filter((l) => l.round === r); return `<div class="rd"><b><span>รอบ ${r}</span><span class="tn">${baht(ls.reduce((a, l) => a + l.price * l.qty, 0))}</span></b>${ls.map((l) => `${l.qty}× ${esc(l.name)}`).join(', ')}</div>`; }).join('') || '<div class="idle">ยังไม่มีรายการ</div>';
      body += `<div class="rd" style="background:#FDEEEC"><b><span>รวมทั้งบิล</span><span class="tn">${baht(o.total)}</span></b></div>`;
      foot = req ? '<div class="lb2" style="text-align:center;color:#8A6400;font-weight:700">แจ้งพนักงานแล้ว รอชำระที่แคชเชียร์</div>' : `<button class="pb o" data-bill="1"${o.rounds ? '' : ' disabled'}>ขอเช็คบิล</button>`;
    }
    this.n.innerHTML = `<div class="th"><b>โต๊ะ ${o.table} · บิลของโต๊ะนี้</b><small>สั่งได้หลายรอบ ทุกรอบเข้าครัวทันที</small></div><div class="tb2">${body}</div>${foot ? `<div class="tf">${foot}</div>` : ''}
      ${closed ? '' : `<div class="tabs3"><button data-tab="menu" class="${this.tab === 'menu' ? 'on' : ''}">เมนู</button><button data-tab="bill" class="${this.tab === 'bill' ? 'on' : ''}">บิล · ${baht(o.total)}</button></div>`}`;
  }
  click(e) {
    const b = e.target.closest('button'); if (!b || b.disabled) return;
    const d = b.dataset, o = this.bill;
    if (d.tab) this.tab = d.tab;
    else if (d.add) this.cart[d.add] = (this.cart[d.add] || 0) + 1;
    else if (d.send) { this.eng.addRound(o.id, Object.entries(this.cart).map(([p, q]) => line(p, null, q))); this.cart = {}; }
    else if (d.bill) { this.eng.requestBill(o.id); return; }
    this.draw();
  }
}

/* ---------- แถบ MVP / ผลตรวจสลิป / เส้นทางการชำระ (ธีมสไลด์) ---------- */
const MVP_STEPS = [['shopping-cart', 'สั่ง'], ['wallet', 'จ่าย'], ['chef-hat', 'เข้าครัว'], ['receipt', 'ตัดยอด'], ['hand-platter', 'ส่งมอบ']];
function mountMvp(el, k) {
  const draw = (flash) => {
    const o = k.track && E.get(k.track), n = E.mvpStep(o);
    el.innerHTML = `<div class="mvp"><span class="lb3">MVP เฟส 1</span>${MVP_STEPS.map((s, i) => `${i ? '<span class="ar">›</span>' : ''}<span class="sp2 ${o && i < n ? 'done' : o && i === n ? 'cur' : ''}">${ic(o && i < n ? 'check' : s[0])}${s[1]}</span>`).join('')}
      <span class="cut"></span><span class="cutl">${n === 5 ? 'MVP ครบ 5 ขั้น' : 'MVP ถึงตรงนี้'}</span><span class="nx">เฟสถัดไป: เปิดโต๊ะ · HQ หลายสาขา · โปรโมชัน</span>
      <span class="trk">${o ? (o.status === 'CANCELLED' ? `${o.no} ยกเลิก` : `ติดตาม ${o.no}`) : 'สั่งที่ตู้เพื่อเริ่มติดตาม'}</span><span class="sale${flash ? ' flash' : ''}"><small>ยอดขายวันนี้ (ตัดยอดแล้ว)</small><b>${baht(E.sales.total)} · ${E.sales.bills} บิล</b></span></div>`;
  };
  E.on((t) => draw(t === 'sale')); k.onChange(() => draw()); draw();
}
const CK = { amount: 'ยอดเงิน', time: 'เวลาโอน', ref: 'เลขอ้างอิง' };
const VERD = { PASS: ['circle-check-big', 'ผ่าน · เข้าครัวทันที'], WARN: ['hourglass', 'รอพนักงานตรวจ'], FAIL: ['circle-x', 'ไม่ผ่าน · ตู้ให้ยื่นใหม่'] };
function mountSlipCk(el, k) {
  const draw = () => {
    const o = k.track && E.get(k.track), s = o && o.slip;
    el.innerHTML = `<div class="sck"><h4>ผลตรวจสลิป <span class="chip">อัตโนมัติ</span></h4>${s ? s.checks.map((c) => `<div class="r ${c.level}">${ic(c.level === 'PASS' ? 'check' : c.level === 'WARN' ? 'triangle-alert' : 'x')}<span><b>${CK[c.key]}</b> ${esc(c.msg)}</span></div>`).join('')
      + (s.verdict === 'WARN' && !['PAYMENT_REVIEW', 'CANCELLED'].includes(o.status) ? `<div class="vd PASS">${ic('circle-check-big')}พนักงานยืนยันแล้ว · เข้าครัว</div>` : s.verdict === 'WARN' && o.status === 'CANCELLED' ? `<div class="vd FAIL">${ic('circle-x')}พนักงานปฏิเสธ · ยกเลิก</div>` : `<div class="vd ${s.verdict}">${ic(VERD[s.verdict][0])}${VERD[s.verdict][1]}</div>`) : '<div class="mut">ยังไม่มีสลิป · โอนในแอปธนาคาร แล้วยื่นสลิปให้กล้องตู้</div>'}</div>`;
  };
  E.on(draw); k.onChange(draw); draw();
}
const PATH = [['monitor', 'ตู้สั่งอาหาร'], ['server', 'ระบบสาขา'], ['cloud', 'Beam'], ['landmark', 'ธนาคาร'], ['bell-ring', 'แจ้งผล'], ['circle-check-big', 'ชำระแล้ว'], ['chef-hat', 'ส่งครัว']];
function mountPath(el, k) {
  const draw = () => {
    const o = k.track && E.get(k.track), g = o && o.gw, st = g ? g.step : -1, ok = g && g.state === 'OK';
    el.innerHTML = `<div class="path"><span class="pl2">เส้นทางการชำระ</span>${PATH.map((p, i) => `${i ? '<span class="pa">›</span>' : ''}<span class="ps ${g && (i < st || (ok && i <= st)) ? 'done' : g && i === st && !ok ? 'cur' : ''}">${ic(p[0])}${p[1]}</span>`).join('')}</div>`;
  };
  E.on(draw); k.onChange(draw); draw();
}

/* ---------- หน้าผู้จัดการ ---------- */
function mountMgr(el, eng) {
  const draw = () => {
    const s = eng.summary(), mx = Math.max(1, ...Object.values(s.byPay));
    const ph = (t, m) => `<span class="ph-tag${m ? ' ok' : ''}">${t}</span>`;
    el.innerHTML = `<div class="mg"><div class="sd"><div class="bd1"><img src="${IMG.logo}" alt="">ResFlow</div><div class="gp">สาขาสยาม</div>
      ${[['layout-dashboard', 'ภาพรวม', 1], ['receipt', 'ออเดอร์'], ['utensils', 'เมนู'], ['wallet', 'ปิดกะ / นับเงิน']].map((n) => `<div class="ni${n[2] ? ' on' : ''}">${ic(n[0])}${n[1]}</div>`).join('')}
      <div class="gp">ส่วนกลาง</div>${[['building-2', 'HQ'], ['tag', 'โปรโมชัน'], ['users', 'สมาชิก']].map((n) => `<div class="ni">${ic(n[0])}${n[1]}${ph('เฟสถัดไป')}</div>`).join('')}</div>
      <div class="mn"><div class="hh"><h2>ภาพรวมวันนี้ · สาขาสยาม</h2><span class="chip g">${ic('circle-check-big')}เครื่องแม่ข่ายสาขา ออนไลน์ · อัปเดต ${hm(Date.now())}</span></div>
      <div class="ks"><div class="kp"><div>ยอดขาย (ตัดยอดแล้ว) ${ph('MVP', 1)}</div><b>${baht(s.sales)}</b></div><div class="kp"><div>บิลที่ปิดแล้ว ${ph('MVP', 1)}</div><b>${s.bills}</b></div>
        <div class="kp"><div>เวลาเฉลี่ย สั่ง → ส่งมอบ</div><b>${s.wait ? s.wait.toFixed(1) + ' นาที' : '—'}</b></div><div class="kp"><div>งานค้างในครัว / รอตรวจสลิป</div><b>${s.kitchen} / ${s.review}</b></div></div>
      <div class="lo"><div class="pn"><h4>ยอดตามช่องทางชำระ ${ph('MVP', 1)}</h4>${Object.entries(s.byPay).map(([k, v]) => `<div class="bar2"><span>${PAY[k].replace(' (Beam)', '').replace(' (EDC)', '')}</span><span class="tr"><i style="width:${v / mx * 100}%"></i></span><b>${baht(v)}</b></div>`).join('')}
        <h4 style="margin-top:8px">เมนูขายดี</h4><ul class="top">${s.top.slice(0, 4).map(([n, q], i) => `<li><span>${i + 1}. ${esc(n)}</span><b class="tn">${q}</b></li>`).join('')}</ul></div>
        <div class="pn"><h4>ความเคลื่อนไหวล่าสุด <span class="chip b">สด</span></h4><div class="fd">${eng.feed.slice(0, 11).map((f) => `<div><span><b>${esc(f.n)}</b> ${esc(f.t)}</span><time>${hm(f.at)}</time></div>`).join('')}</div></div>
        <div class="pn nx"><h4>เทียบทุกสาขา ${ph('เฟสถัดไป')}</h4><table><tr><th>สาขา</th><th>ยอดขาย</th><th>บิล</th></tr><tr><td>สยาม (สาขานี้)</td><td>${baht(s.sales)}</td><td>${s.bills}</td></tr><tr><td>บรรทัดทอง</td><td>฿18,420</td><td>172</td></tr><tr><td>เชียงใหม่ นิมมาน</td><td>฿12,960</td><td>131</td></tr></table>
          <div class="note">${ic('info')}<span>ตัวเลขสาขาอื่นเป็นตัวอย่าง ส่วนนี้ใช้ได้เมื่อเปิด HQ ส่วนกลาง</span></div></div></div></div></div>`;
  };
  let t = 0; eng.on(() => { clearTimeout(t); t = setTimeout(draw, 60); }); draw();
}

/* ---------- ถาดกระดาษใต้ตู้ / เครื่องพิมพ์ ---------- */
function dropPaper(sel, html, w) {
  const t = $(sel); if (!t) return;
  t.innerHTML = `<div class="out anim"><div style="zoom:${w / 300};width:300px">${html}</div></div>`;
}

/* ---------- ประกอบเข้ากับสไลด์ ---------- */
D.seed(); E.seed();
const ENG = { main: E, demo: D };
$$('[data-mount]').forEach((el) => {
  const d = el.dataset, eng = ENG[d.eng || 'demo'], w = +d.w, live = d.eng === 'main';
  const box = { bw: +d.bw || 480, bh: +d.bh || 290, cols: +d.cols || 3, max: +d.max || 6, tables: !!d.tables, static: !live };
  if (d.mount === 'tv') new TV(el, eng, w, !live);
  if (d.mount === 'receipt') mountPaper(el, w, receiptHTML(SAMPLE));
  if (d.mount === 'vqr') mountPaper(el, w, vqrHTML({ table: 5, guests: 2, token: 'T5DEMO', ts: { createdAt: SAMPLE.ts.createdAt } }));
  if (d.mount === 'kiosk') { const k = new Kiosk(el, eng, w, { pay: d.pay || 'gateway', static: !live, screen: d.screen, onReceipt: live ? (o) => dropPaper('#' + d.tray, receiptHTML(o), 140) : null }); if (d.id) K[d.id] = k; }
  if (d.mount === 'kds') new KDS(el, eng, w, box);
  if (d.mount === 'cashier') new Cashier(el, eng, w, box);
  if (d.mount === 'tables') new Tables(el, eng, w, box);
  if (d.mount === 'tphone') new TPhone(el, eng, w);
  if (d.mount === 'mgr') mountMgr(el, eng);
});
// อุปกรณ์ที่ผูกกับตู้ (ต้องสร้างตู้ก่อน)
$$('[data-dev]').forEach((el) => {
  const d = el.dataset, k = K[d.k], w = +d.w;
  if (d.dev === 'bank') new Bank(el, k, w);
  if (d.dev === 'edc') new Edc(el, k, w);
  if (d.dev === 'mvp') mountMvp(el, k);
  if (d.dev === 'slipck') mountSlipCk(el, k);
  if (d.dev === 'path') mountPath(el, k);
});
// สลับมือถือ / เครื่อง EDC บนสไลด์ Gateway (สลับเองตามวิธีที่ลูกค้าเลือก)
$$('[data-dtab]').forEach((tb) => {
  const k = K[tb.dataset.dtab], show = (v) => { $$('button', tb).forEach((b) => b.classList.toggle('on', b.dataset.d === v)); $$('[data-pane]', tb.closest('.dev')).forEach((p) => { p.style.display = p.dataset.pane === v ? '' : 'none'; }); };
  tb.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) show(b.dataset.d); });
  k.onChange(() => { if (k.screen === 'edc') show('edc'); else if (k.screen === 'beamqr') show('bank'); });
  show('bank');
});
$$('.tray,.vtray').forEach((t) => { t.innerHTML = `<div class="hint">${t.classList.contains('vtray') ? 'เปิดโต๊ะแล้ว สลิป QR จะพิมพ์ออกตรงนี้' : 'สั่งและชำระที่ตู้ ใบรับออเดอร์จะออกตรงนี้'}</div>`; });
$$('[data-say]').forEach((b) => b.addEventListener('click', () => {
  const th = b.dataset.say === 'th';
  Voice.speak(th ? 'ขอเชิญหมายเลข, เอ ศูนย์ หนึ่ง สอง, รับอาหารที่เคาน์เตอร์ครับ' : 'Order number A zero one two is ready at the counter.', th ? 'th-TH' : 'en-US');
}));

/* ---------- ขยายจอ ---------- */
function closeZoom() {
  $$('.zoomed.on').forEach((zo) => {
    const z = zo._src; if (!z) return;
    z.home.appendChild(z.node); z.node.style.transform = ''; z.node.style.transformOrigin = ''; zo.classList.remove('on'); $('.zi', zo).innerHTML = ''; zo._src = null;
  });
}
$$('[data-zoom]').forEach((b) => b.addEventListener('click', () => {
  if (Demo.on) return;
  closeZoom();
  const zo = b.closest('.slide').querySelector('.zoomed'), home = $(b.dataset.zoom), node = home.firstElementChild, zi = $('.zi', zo);
  const w = node.offsetWidth, h = node.offsetHeight, k = Math.min(1180 / w, 600 / h);
  zo._src = { home, node }; zi.style.width = w * k + 'px'; zi.style.height = h * k + 'px';
  zi.appendChild(node); node.style.transformOrigin = '0 0'; node.style.transform = `scale(${k})`; zo.classList.add('on');
}));
$$('.zoomed .zx').forEach((b) => { b.onclick = closeZoom; });

/* ---------- ปุ่มควบคุม + เล่นสาธิตอัตโนมัติ ---------- */
const STOP = Symbol('stop');
const Demo = {
  on: false, tok: 0, cur: null,
  ui() { $$('[data-demo]').forEach((b) => { const me = this.on && b === this.cur; b.innerHTML = me ? ic('x') + 'หยุดสาธิต' : ic('play') + 'เล่นสาธิต'; b.classList.toggle('p', !me); }); },
  stop() { if (!this.on) return; this.on = false; this.tok++; this.ui(); $$('.frm.hot').forEach((f) => f.classList.remove('hot')); $$('.hotb').forEach((f) => f.classList.remove('hotb')); },
  async run(btn, script) {
    const nar = btn.closest('.ctrl').querySelector('.nar');
    if (this.on && this.cur === btn) { this.stop(); Voice.stop(); nar.innerHTML = nar.dataset.n0; return; }
    this.stop(); this.on = true; this.cur = btn; const my = ++this.tok; this.ui(); closeZoom();
    const ck = () => { if (this.tok !== my) throw STOP; };
    const pause = async (ms) => { for (let t = 0; t < ms; t += 100) { await wait(100); ck(); } };
    const api = {
      ck, pause, n: 0, N: 0,
      tell: (t, b) => { nar.innerHTML = `<b>ขั้นที่ ${++api.n} จาก ${api.N} · ${t}</b>${b}`; },
      hot: (id) => { $$('.frm.hot').forEach((f) => f.classList.remove('hot')); if (id) $(id).classList.add('hot'); },
      tap: async (root, sel, ms = 520) => { ck(); const b = $(sel, root); if (!b) return; b.classList.add('hotb'); await pause(ms); b.classList.remove('hotb'); const b2 = $(sel, root); if (b2 && !b2.disabled) b2.click(); await pause(160); },
      voice: async () => { await pause(150); while (Voice.playing || Voice.q.length) await pause(100); },
      until: async (f, max = 8000) => { for (let t = 0; t < max && !f(); t += 100) await pause(100); },
      // ครัวกดพร้อมเสิร์ฟทุกใบของออเดอร์จ่ายก่อนที่อยู่ในครัว แล้วรอเสียงเรียกจบ
      finish: async (kd, tv = '#fSt') => {
        $('[data-st=ALL]', kd).click();
        for (let t = E.tickets.find((x) => x.state !== 'READY' && E.get(x.oid).mode === 'PAY_FIRST'); t; t = E.tickets.find((x) => x.state !== 'READY' && E.get(x.oid).mode === 'PAY_FIRST')) await api.tap(kd, `[data-t="${t.id}"]`, 600);
        api.hot(tv); await api.voice();
      },
      order: async (k, items, frame) => {
        if (k.screen !== 'attract') k.reset();
        api.hot(frame);
        await api.tap(k.n, '[data-act=start]'); await api.tap(k.n, '[data-v=DINE_IN]');
        for (const [pid, pick] of items) {
          const m = menu(pid);
          if (k.cat !== m.cat) await api.tap(k.n, `[data-cat="${m.cat}"]`);
          await api.tap(k.n, `[data-pid="${pid}"]`);
          for (const g of Object.keys(pick || {})) await api.tap(k.n, `[data-g="${g}"][data-v="${pick[g]}"]`, 380);
          await api.tap(k.n, '[data-act=add]');
        }
        await api.tap(k.n, '[data-act=cart]'); await api.tap(k.n, '[data-act=checkout]');
      },
    };
    try {
      Voice.stop(); await Voice.idle(); ck();
      await script(api);
      this.on = false; this.ui(); api.hot(null);
    } catch (e) { if (e !== STOP) { console.error(e); this.stop(); } }
  },
};
const ticketOf = (oid, st) => E.tickets.find((t) => t.oid === oid && t.state !== 'READY' && (!st || t.station === st));
const SCRIPTS = {
  async slip(a) {
    const k = K.kS, kd = KDS_OF('#hSk'), cs = CASH_OF('#hSc'), bank = '#hSb';
    a.N = 9; E.clear(); $('#trayS').innerHTML = '';
    a.tell('ลูกค้าสั่งที่ตู้', 'เลือกทานที่ร้าน สุกี้หมูแห้ง เส้นบะหมี่ และชาไทยเย็น');
    await a.order(k, [['P-SK1', { style: 1, noodle: 1 }], ['P-DR2']], '#fSk');
    a.tell('เลือกจ่ายด้วย QR ร้าน', 'ตู้แสดง QR พร้อมเพย์ของร้าน ยังไม่เข้าครัวจนกว่าจะชำระ');
    await a.tap(k.n, '[data-pay=SLIP]'); await a.pause(900);
    a.hot('#fSb'); a.tell('ลูกค้าโอนเงินในแอปธนาคาร', 'สแกน QR แล้วยืนยันโอน ได้สลิปในมือถือ');
    await a.tap($(bank), '[data-a=transfer]', 700); await a.pause(700);
    a.tell('ยื่นสลิปที่ถูกต้องให้กล้องตู้', 'ระบบตรวจยอดเงิน เวลาโอน และเลขอ้างอิง ผ่านครบ ออเดอร์เข้าครัวทันทีโดยไม่ต้องมีพนักงาน');
    await a.tap($(bank), '[data-a=submit]', 700); a.hot('#fSk'); await a.until(() => k.screen === 'done'); a.hot('#fSd'); await a.pause(2200);
    a.tell('ออเดอร์ที่สอง ยื่นสลิปซ้ำ', 'สลิปเดิมถูกใช้ไปแล้ว ระบบตรวจพบและไม่ให้ผ่าน ตู้ขอให้ยื่นใหม่');
    await a.order(k, [['P-SS1', { style: 0 }]], '#fSk'); await a.tap(k.n, '[data-pay=SLIP]'); a.hot('#fSb');
    await a.tap($(bank), '[data-a=transfer]'); await a.tap($(bank), '[data-kind=dup]'); await a.tap($(bank), '[data-a=submit]');
    a.hot('#fSk'); await a.until(() => k.slipState === 'fail'); await a.pause(2200);
    a.tell('ยื่นสลิปที่ภาพไม่ชัด', 'ระบบอ่านไม่ออก จึงไม่ปล่อยผ่านเอง ส่งให้พนักงานตรวจที่แคชเชียร์');
    await a.tap(k.n, '[data-act=retry]'); a.hot('#fSb'); await a.tap($(bank), '[data-kind=blur]'); await a.tap($(bank), '[data-a=submit]');
    await a.until(() => k.screen === 'review'); a.hot('#fSc'); await a.pause(1800);
    a.tell('แคชเชียร์ยืนยันสลิป', 'ดูสลิปแล้วกด “ยืนยัน” ออเดอร์เข้าครัวทันที');
    await a.tap(cs, '[data-ok]', 800); await a.pause(1000);
    a.hot('#fSd'); a.tell('ครัวทำเสร็จ กดพร้อมเสิร์ฟ', 'ครบทุกสถานี ระบบตัดยอดเข้ายอดขายวันนี้ และเรียกหมายเลขขึ้นจอพร้อมเสียง');
    await a.finish(kd);
    a.hot('#fSc'); a.tell('ส่งมอบให้ลูกค้า', 'แคชเชียร์กด “ส่งมอบแล้ว” แถบ MVP ครบ 5 ขั้น · MVP เฟสแรกทำงานถึงตรงนี้');
    await a.tap(cs, '[data-tab=ready]', 400);
    while ($('[data-hand]', cs)) await a.tap(cs, '[data-hand]', 700);
  },
  async gw(a) {
    const k = K.kG, kd = KDS_OF('#hGd'), bank = $('[data-pane=bank]'), edc = $('[data-pane=edc]');
    a.N = 8; E.clear(); $('#trayG').innerHTML = '';
    a.tell('ลูกค้าสั่งที่ตู้', 'สุกี้ทะเลน้ำ เส้นวุ้นเส้น');
    await a.order(k, [['P-SS1', { style: 0 }]], '#fGk');
    a.tell('เลือก QR พร้อมเพย์', 'ตู้ขอ QR จาก Beam ยอดเงินฝังอยู่ใน QR และหมดอายุใน 5 นาที');
    await a.tap(k.n, '[data-pay=BEAM_QR]'); a.hot('#fGp'); await a.pause(1500);
    a.hot('#fGv'); a.tell('ลูกค้าสแกนและยืนยันในแอป', 'ธนาคารแจ้ง Beam แล้ว Beam แจ้งระบบสาขา ตู้ไปต่อเอง ไม่ต้องมีคนตรวจ');
    await a.tap(bank, '[data-a=scan]'); await a.tap(bank, '[data-a=pay]', 700); a.hot('#fGp'); await a.until(() => k.screen === 'done'); await a.pause(2000);
    a.hot('#fGk'); a.tell('ออเดอร์ที่สอง จ่ายด้วยบัตร', 'เลือก “บัตร / e-wallet” ตู้ส่งยอดไปที่เครื่อง EDC ข้างจอเอง');
    await a.order(k, [['P-SK3', { style: 1 }], ['P-DR1']], '#fGk'); await a.tap(k.n, '[data-pay=EDC]'); await a.pause(800);
    a.hot('#fGv'); a.tell('บัตรถูกปฏิเสธ', 'ตู้แจ้งลูกค้าทันที ให้ลองใหม่หรือเลือกวิธีอื่น ออเดอร์ยังไม่เข้าครัว');
    await a.tap(edc, '[data-a=no]', 700); await a.until(() => k.edcFail); a.hot('#fGk'); await a.pause(1800);
    a.tell('แตะบัตรอีกครั้ง อนุมัติ', 'เครื่อง EDC อนุมัติ ระบบรับผล ออเดอร์เข้าครัวทันที');
    await a.tap(k.n, '[data-act=repay]'); await a.tap(k.n, '[data-pay=EDC]'); a.hot('#fGv'); await a.pause(600); await a.tap(edc, '[data-a=ok]', 700);
    await a.until(() => k.screen === 'done'); await a.pause(1500);
    a.hot('#fGd'); a.tell('ครัวพร้อมเสิร์ฟ', 'ระบบตัดยอดเข้ายอดขายวันนี้ แล้วเรียกหมายเลขขึ้นจอพร้อมเสียง');
    await a.finish(kd, '#fGt');
    a.tell('ส่งมอบให้ลูกค้า', 'ส่งมอบแล้ว แถบ MVP ครบ 5 ขั้น · ทั้งสองโหมดชำระเงินจบที่จุดเดียวกัน');
    E.list(['READY'], 'PAY_FIRST').forEach((o) => E.handOver(o.id)); a.hot(null); await a.pause(400);
  },
  async table(a) {
    const tl = $('#hTt .tl'), ph = $('#hTp .tp'), kd = KDS_OF('#hTd'), cs = CASH_OF('#hTc');
    a.N = 8; E.clear(); $('#vtray').innerHTML = ''; TB.set('sid', null); TB.set('sel', 5); TB.set('guests', 2);
    a.hot('#fTt'); a.tell('พนักงานเปิดโต๊ะ 5', 'เลือกโต๊ะ ใส่จำนวนคน กด “เปิดโต๊ะ” สลิป QR พิมพ์ออกเอง 1 ใบ = 1 บิล');
    await a.tap(tl, '[data-t="5"]'); await a.tap(tl, '[data-g="1"]', 400); await a.tap(tl, '[data-g="-1"]', 400); await a.tap(tl, '[data-open]', 700); await a.pause(1200);
    a.hot('#fTp'); a.tell('ลูกค้าสแกนสลิป', 'เมนูของโต๊ะ 5 ขึ้นในมือถือ ไม่ต้องลงแอป');
    await a.pause(1300);
    a.tell('สั่งรอบที่ 1', 'สุกี้หมูนุ่ม 2 ที่ และชาไทยเย็น 2 แก้ว ส่งรอบนี้แล้วเข้าครัวทันที');
    for (const p of ['P-SK3', 'P-SK3', 'P-DR2', 'P-DR2']) await a.tap(ph, `[data-add="${p}"]`, 300);
    await a.tap(ph, '[data-send]', 700); a.hot('#fTd'); await a.pause(1500);
    a.tell('ครัวเห็น “โต๊ะ 5 · รอบ 1”', 'ทำเสร็จกดพร้อมเสิร์ฟ พนักงานยกไปที่โต๊ะ ไม่ต้องเรียกคิว');
    for (let i = 0; i < 2; i++) { const t = E.tickets.find((x) => x.label === 'โต๊ะ 5 · รอบ 1' && x.state !== 'READY'); if (t) await a.tap(kd, `[data-t="${t.id}"]`, 500); }
    a.hot('#fTp'); a.tell('สั่งรอบที่ 2', 'สั่งเพิ่มได้เรื่อย ๆ จากสลิปใบเดิม ทุกรอบรวมอยู่ในบิลเดียว');
    await a.tap(ph, '[data-add="P-SS1"]', 400); await a.tap(ph, '[data-add="P-AP1"]', 400); await a.tap(ph, '[data-send]', 700); a.hot('#fTd'); await a.pause(1400);
    a.hot('#fTp'); a.tell('ลูกค้ากดขอเช็คบิล', 'โต๊ะ 5 ในผังเปลี่ยนเป็นสีเหลือง “ขอเช็คบิล” แคชเชียร์เห็นทันที');
    await a.tap(ph, '[data-tab=bill]', 500); await a.pause(800); await a.tap(ph, '[data-bill]', 700); a.hot('#fTt'); await a.pause(1500);
    a.hot('#fTc'); a.tell('แคชเชียร์ปิดบิล', 'สแกนสลิปของโต๊ะ เลือกวิธีชำระ (ตรวจสลิป หรือ Gateway) กดปิดบิล ระบบตัดยอด โต๊ะว่างทันที');
    await a.tap(cs, '[data-tab=bill]', 300); await a.tap(cs, '[data-m=SLIP]', 500); await a.tap(cs, '[data-close]', 800); await a.pause(1600);
    a.hot('#fTt'); a.tell('จบการสาธิต', 'สลิปของโต๊ะนี้ใช้สั่งต่อไม่ได้แล้ว · โหมดเปิดโต๊ะเป็นงานเฟสถัดไป');
    await a.pause(400);
  },
};
const KDS_OF = (h) => $(h + ' .kd'), CASH_OF = (h) => $(h + ' .cs');
$$('[data-demo]').forEach((b) => {
  const nar = b.closest('.ctrl').querySelector('.nar'); nar.dataset.n0 = nar.innerHTML;
  b.onclick = () => Demo.run(b, SCRIPTS[b.dataset.demo]);
});
$$('[data-mute]').forEach((b) => { b.onclick = () => { Voice.muted = !Voice.muted; $$('[data-mute]').forEach((x) => { x.innerHTML = Voice.muted ? ic('volume-x') + 'เปิดเสียง' : ic('volume-2') + 'ปิดเสียง'; }); if (Voice.muted) try { speechSynthesis.cancel(); } catch (e) {} }; });
$$('[data-seed]').forEach((b) => { b.onclick = () => { Demo.stop(); Voice.stop(); E.seed(); b.closest('.ctrl').querySelector('.nar').innerHTML = '<b>เติมออเดอร์ตัวอย่างแล้ว</b>มีงานค้างในครัว สลิปรอตรวจ เงินสดรอรับ และโต๊ะ 3 เปิดอยู่'; }; });
$$('[data-clear]').forEach((b) => { b.onclick = () => { Demo.stop(); Voice.stop(); E.clear(); TB.set('sid', null); $$('.tray,.vtray').forEach((t) => { t.innerHTML = '<div class="hint">เริ่มใหม่แล้ว</div>'; }); b.closest('.ctrl').querySelector('.nar').innerHTML = '<b>เริ่มใหม่แล้ว</b>ยังไม่มีออเดอร์ ยอดขายเริ่มที่ ฿0'; }; });
