// รวมทุกอย่างเป็นไฟล์เดียว: node presentation/build.mjs [--pdf] [--public]
// ต้นแบบ: queue_2026/presentation/build.mjs (ธีมและโครงเดียวกัน)
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { createRequire } from 'module';
import { execFileSync } from 'child_process';
const dir = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(dir, '..');
const rd = (f) => fs.readFileSync(path.join(dir, f), 'utf8');
// --public = ฉบับเผยแพร่บนเว็บ andamantech.net/demos: ตัดสไลด์ภายใน/แทนข้อความ ตามค่าใน presentation/public.config.json
const PUB = process.argv.includes('--public') ? JSON.parse(rd('public.config.json')) : null;
// แทนข้อความแบบต้องเจอทุกคู่ ถ้าต้นฉบับเปลี่ยนจนหาไม่เจอให้ build ล้ม ไม่ปล่อยข้อมูลภายในหลุดออกไปเงียบ ๆ
const swap = (h, pairs, where) => { for (const [a, b] of pairs || []) { if (!h.includes(a)) throw new Error(`public (${where}): ไม่เจอ "${a}"`); h = h.split(a).join(b); } return h; };
const b64 = (f) => fs.readFileSync(path.join(dir, 'assets', f)).toString('base64');
const lucide = createRequire(import.meta.url)('./vendor/lucide.min.js');

const used = new Set();
const pascal = (n) => n.split('-').map((s) => s[0].toUpperCase() + s.slice(1)).join('');
const has = (n) => !!lucide.icons[pascal(n)];
const inner = (n) => {
  const ic = lucide.icons[pascal(n)];
  if (!ic) throw new Error('ไม่มีไอคอน ' + n);
  used.add(n);
  return ic.map(([t, a]) => `<${t} ${Object.entries(a).filter(([x]) => x !== 'key').map(([x, v]) => `${x}="${v}"`).join(' ')}/>`).join('');
};
const ic = (n) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${inner(n)}</svg>`;

/* ---------- ตัวช่วยวาดผัง (เหมือนต้นแบบ) ---------- */
const tw = (s, px = 13) => [...s].filter((c) => !/[ัิ-ฺ็-๎]/.test(c)).length * px * 0.56;
const I = (n, x, y, s, c = 'in') => `<svg x="${x}" y="${y}" width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" class="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${inner(n)}</svg>`;
const rect = (x, y, w, h, c = '', r = 12) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="${c || 'bx'}"/>`;
const T = (x, y, s, c = '', a = 'start') => `<text x="${x}" y="${y}" class="${c}" text-anchor="${a}">${s}</text>`;
const N = (x, y, n, g) => `<circle cx="${x}" cy="${y}" r="12" class="nc ${g ? 'g' : ''}"/>${T(x, y + 4.6, n, 'nt', 'middle')}`;
const box = (x, y, w, h, icon, t, s, k = '') => {
  const ik = k === 'g' ? 'ig' : k === 'b' ? 'ib' : 'in', cy = y + h / 2;
  const subs = s ? [].concat(s) : [];
  const ty = cy + 5 - subs.length * 10;
  return rect(x, y, w, h, 'bx ' + k) + `<rect x="${x + 14}" y="${cy - 20}" width="40" height="40" rx="10" class="it ${k === 'b' ? 'b' : k === 'g' ? '' : 'n'}"/>` + I(icon, x + 24, cy - 10, 20, ik)
    + T(x + 66, ty, t, 'tt') + subs.map((l, i) => T(x + 66, ty + 21 * (i + 1), l, 'ts')).join('');
};
const L = (pts, c = '', end = true, start = false, R = 14) => {
  const len = (p, q) => Math.hypot(q[0] - p[0], q[1] - p[1]);
  const at = (p, q, d) => { const k = d / len(p, q); return [p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k].join(' '); };
  const mk = `url(#m${c.includes('g') ? 'g' : c.includes('b') ? 'b' : 'n'})`;
  const room = (k) => { const n = len(pts[k], pts[k + 1]); return k === 0 ? n - (start ? 9 : 0) : k === pts.length - 2 ? n - (end ? 9 : 0) : n / 2; };
  let d = 'M' + pts[0].join(' ');
  for (let i = 1; i < pts.length - 1; i++) {
    const r = Math.min(R, room(i - 1), room(i));
    d += `L${at(pts[i], pts[i - 1], r)}Q${pts[i].join(' ')} ${at(pts[i], pts[i + 1], r)}`;
  }
  return `<path d="${d}L${pts[pts.length - 1].join(' ')}" class="ln ${c}" ${end ? `marker-end="${mk}"` : ''} ${start ? `marker-start="${mk}"` : ''}/>`;
};
const lab = (x, y, s, bg = '') => { const w = tw(s) + 14; return `<rect x="${x - w / 2}" y="${y - 11}" width="${w}" height="22" rx="5" class="lbg ${bg}"/>${T(x, y + 4.5, s, 'tl', 'middle')}`; };
let gid = 0;
const svg = (w, h, body, title) => { const k0 = ++gid; body = body.replace(/url\(#m([ngb])\)/g, `url(#m${k0}$1)`); return `<svg class="dg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${title}"><defs>${['n', 'g', 'b'].map((k) => `<marker id="m${k0}${k}" viewBox="0 0 10 10" refX="8.5" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0 0L10 5L0 10z" class="mk ${k}"/></marker>`).join('')}</defs>${body}</svg>`; };

const D = {
  // โครงสร้างระบบ: ร้าน (LAN) · อินเทอร์เน็ต · มือถือลูกค้า
  arch() {
    let o = `<rect x=".5" y=".5" width="808" height="587" rx="14" class="zone"/>` + T(20, 27, 'ร้าน · เครือข่ายในร้าน (LAN / Wi-Fi) ขายได้แม้ไม่มีอินเทอร์เน็ต', 'tl')
      + `<rect x="836.5" y=".5" width="371" height="372" rx="14" class="zone"/>` + T(856, 27, 'อินเทอร์เน็ต', 'tl')
      + `<rect x="836.5" y="392.5" width="371" height="195" rx="14" class="zone"/>` + T(856, 419, 'มือถือลูกค้า', 'tl');
    // เส้น
    o += [98, 198, 298].map((y) => L([[250, y], [280, y]], y === 98 ? 'g' : '', true, true)).join('')
      + [98, 198, 298].map((y) => L([[540, y], [570, y]], 'b')).join('')
      + L([[410, 410], [410, 490], [250, 490]], '', true, true)
      + L([[540, 148], [826, 148], [826, 205], [856, 205]], 'b', true, true)
      + L([[800, 398], [842, 398], [842, 225], [856, 225]], 'b', true, true)
      + L([[480, 50], [480, 40], [1030, 40], [1030, 62]], 'd', true, true)
      + L([[1030, 450], [1030, 255]], 'b d');
    o += box(20, 60, 230, 76, 'mouse-pointer-click', 'ตู้สั่งอาหาร', ['สั่งเอง จ่ายเอง'], 'g') + box(20, 160, 230, 76, 'monitor', 'แคชเชียร์ / POS', ['ติดตั้งโปรแกรมหลัก'], 'g')
      + box(20, 260, 230, 76, 'tablet', 'แท็บเล็ตโต๊ะ', ['เปิดโต๊ะ · เฟสถัดไป']) + box(20, 452, 230, 76, 'layout-dashboard', 'ผู้จัดการ', ['ยอดขาย ปิดกะ'], 'b');
    o += rect(280, 50, 260, 360, 'bx g') + `<rect x="298" y="68" width="40" height="40" rx="10" class="it"/>` + I('server', 308, 78, 20, 'ig') + T(352, 85, 'เครื่องแม่ข่ายสาขา', 'tt') + T(352, 105, 'อยู่ในเครื่องแคชเชียร์', 'ts');
    [['shopping-cart', 'รับออเดอร์'], ['shield-check', 'ตรวจเงิน'], ['chef-hat', 'ส่งครัว'], ['megaphone', 'เรียกคิว'], ['receipt', 'ตัดยอดขาย'], ['database', 'เก็บประวัติ']].forEach(([i, t], k) => {
      const x = 294 + (k % 2) * 120, y = 134 + Math.floor(k / 2) * 56; o += rect(x, y, 112, 46, 'bx', 8) + I(i, x + 10, y + 14, 18, 'ig') + T(x + 34, y + 28, t, 'tl');
    });
    o += T(410, 316, 'ทุกการกดเห็นทุกจอทันที', 'ts', 'middle') + T(410, 338, 'ไม่ต้องรีเฟรช', 'ts', 'middle');
    o += box(570, 60, 230, 76, 'chef-hat', 'จอครัว', ['ครัวร้อน บาร์ ของหวาน'], 'b') + box(570, 160, 230, 76, 'printer', 'เครื่องพิมพ์', ['ใบรับ ใบครัว'])
      + box(570, 260, 230, 76, 'monitor', 'จอเรียกคิว', ['เลขพร้อมเสียง'], 'b') + box(570, 360, 230, 76, 'credit-card', 'เครื่อง EDC', ['ต่ออินเทอร์เน็ต']);
    o += box(856, 62, 330, 86, 'building-2', 'HQ ส่วนกลาง', ['เมนูกลาง ราคาต่อสาขา · เฟสถัดไป']) + box(856, 170, 330, 86, 'landmark', 'Beam / ธนาคาร', ['QR พร้อมเพย์ และบัตร (โหมด Gateway)'], 'b')
      + box(856, 450, 330, 86, 'smartphone', 'แอปธนาคารของลูกค้า', ['สแกน QR ร้าน หรือ QR Beam']);
    o += lab(410, 450, 'ดูยอด ตั้งค่า') + lab(690, 148, 'ขอ QR · รับผล') + lab(760, 40, 'ส่งยอดขึ้น · ดึงเมนูลง') + lab(1030, 352, 'จ่ายผ่านแอป') + lab(842, 300, 'ผลบัตร');
    return svg(1208, 588, o, 'โครงสร้างระบบ ResFlow');
  },
  // ขั้นตอนแบบจ่ายก่อน 10 ขั้น
  flow() {
    const lanes = [['user-round', 'ลูกค้า'], ['mouse-pointer-click', 'ตู้สั่งอาหาร'], ['server', 'ระบบสาขา'], ['chef-hat', 'ครัว'], ['monitor', 'จอเรียกคิว'], ['wallet', 'แคชเชียร์']];
    const H = 98, X0 = 140, CW = (1208 - 140) / 9, BW = 104, BH = 62;
    let o = '';
    lanes.forEach((l, i) => { o += `<rect x=".5" y="${i * H + .5}" width="1207" height="${H}" class="lane ${i % 2 ? 'alt' : ''}"/>` + `<rect x="18" y="${i * H + 18}" width="34" height="34" rx="10" class="it n"/>` + I(l[0], 25, i * H + 25, 20, 'in') + T(18, i * H + 76, l[1], 'tt'); });
    const cx = (c) => X0 + c * CW + CW / 2, cy = (l) => l * H + H / 2, hw = BW / 2, hh = BH / 2;
    const S = [[0, 0, 'เลือกเมนู', 'ที่ตู้'], [1, 1, 'เลือกวิธีจ่าย', 'QR / บัตร'], [2, 0, 'จ่ายเงิน', 'มือถือ / บัตร'], [3, 2, 'ยืนยันชำระ', 'สลิป / Gateway', 'g'], [4, 2, 'ส่งครัว', 'แยกสถานี', 'g'],
      [5, 3, 'ทำอาหาร', 'พร้อมเสิร์ฟ', 'b'], [6, 2, 'ตัดยอด', 'เข้ายอดขาย', 'g'], [7, 4, 'เลขขึ้นจอ', 'พร้อมเสียง', 'b'], [8, 5, 'ส่งมอบ', 'ปิดรายการ', 'b'], [8, 0, 'รับอาหาร', 'ที่เคาน์เตอร์']];
    const con = (a, b, c = '', dx = 0) => { const [A, B] = [S[a], S[b]]; return A[1] === B[1] ? L([[cx(A[0]) + hw, cy(A[1])], [cx(B[0]) - hw, cy(B[1])]], c) : L([[cx(A[0]) + hw, cy(A[1])], [cx(B[0]) + dx, cy(A[1])], [cx(B[0]) + dx, cy(B[1]) + (cy(B[1]) > cy(A[1]) ? -hh : hh)]], c); };
    o += con(0, 1) + con(1, 2) + con(2, 3, 'g') + con(3, 4, 'g') + con(4, 5, 'b') + con(5, 6, 'g') + con(6, 7, 'b') + con(7, 8, 'b', -22) + L([[cx(8) + 22, cy(5) - hh], [cx(8) + 22, cy(0) + hh]], 'b');
    S.forEach((s, i) => { const x = cx(s[0]) - hw, y = cy(s[1]) - hh; o += rect(x, y, BW, BH, 'bx ' + (s[4] || ''), 10) + T(cx(s[0]), y + 27, s[2], 'tt', 'middle') + T(cx(s[0]), y + 48, s[3], 'ts', 'middle') + N(x + 4, y + 2, i + 1, s[4] === 'g'); });
    return svg(1208, 588, o, 'ขั้นตอนการทำงานแบบจ่ายก่อน');
  },
  // วงจรสถานะ (การ์ดกว้าง ~480)
  states() {
    let o = '';
    const W = 140, H = 58, X = [0, 200, 400], Y = [6, 168, 330], my = Y[1] + H / 2;
    const st = (x, r, t, s, k, i) => {
      const y = Y[r], ik = k === 'g' ? 'ig' : k === 'b' ? 'ib' : 'in';
      return rect(x, y, W, H, 'bx ' + k, 10) + `<rect x="${x + 10}" y="${y + 13}" width="32" height="32" rx="8" class="it ${k === 'b' ? 'b' : k === 'g' ? '' : 'n'}"/>`
        + I(i, x + 18, y + 21, 16, ik) + T(x + 52, y + 26, t, 'tt') + T(x + 52, y + 45, s, 'ts');
    };
    o += L([[W, my], [X[1], my]], 'g') + L([[X[1] + W, my], [X[2], my]], 'b') + L([[X[2] + W / 2, Y[1] + H], [X[2] + W / 2, Y[2]]], 'b') + L([[X[2], Y[2] + H / 2], [X[1] + W, Y[2] + H / 2]], 'g')
      + L([[50, Y[1]], [50, Y[0] + H / 2], [X[1], Y[0] + H / 2]], 'd') + L([[X[1] + W / 2, Y[0] + H], [X[1] + W / 2, Y[1]]], 'g') + L([[50, Y[1] + H], [50, Y[2]]], '');
    o += st(X[0], 1, 'รอชำระ', 'QR บัตร เงินสด', '', 'wallet') + st(X[1], 0, 'รอตรวจสลิป', 'พนักงานดู', '', 'hourglass') + st(X[1], 1, 'ชำระแล้ว', 'ส่งครัวทันที', 'g', 'circle-check-big')
      + st(X[2], 1, 'กำลังทำ', 'จอครัว', 'b', 'chef-hat') + st(X[2], 2, 'พร้อมรับ', 'ตัดยอด เรียกคิว', 'b', 'megaphone') + st(X[1], 2, 'ส่งมอบแล้ว', 'ปิดรายการ', 'g', 'hand-platter') + st(X[0], 2, 'ยกเลิก', 'มีเหตุผลกำกับ', '', 'x');
    o += T(170, my - 8, 'ผ่าน', 'tl', 'middle') + T(370, my - 8, 'ครัวรับ', 'tl', 'middle') + T(58, 22, 'อ่านไม่ชัด', 'tl') + T(278, 130, 'ยืนยัน', 'tl') + T(462, 300, 'พร้อมเสิร์ฟ', 'tl', 'end') + T(370, Y[2] + H / 2 - 8, 'ส่งมอบ', 'tl', 'middle') + T(58, 296, 'ไม่ผ่าน / หมดเวลา', 'tl');
    return svg(544, Y[2] + H + 4, o, 'วงจรสถานะออเดอร์');
  },
  // เส้นเชื่อมอุปกรณ์ในหน้าภาพรวม (ตำแหน่งเดียวกับต้นแบบ)
  wires() {
    let o = L([[352, 500], [392, 500], [392, 294]], 'b', false) + L([[352, 552], [474, 552], [474, 446]], 'g', false)
      + L([[548, 408], [576, 408], [576, 318], [1100, 318], [1100, 338]], 'g') + [692, 896].map((x) => L([[x - 14, 318], [x, 318], [x, 338]], 'g')).join('') + L([[212, 452], [105, 452], [105, 298]], 'd');
    o += L([[940, 340], [940, 282]], 'b d', true, true);
    o += lab(392, 330, 'สาย HDMI') + lab(424, 552, 'เครือข่าย') + lab(105, 378, 'พิมพ์ใบรับ') + lab(760, 318, 'LAN / Wi-Fi') + lab(1056, 298, 'อินเทอร์เน็ต · ส่งยอดขึ้น ดึงเมนูลง');
    return svg(1208, 588, o, 'เส้นเชื่อมต่ออุปกรณ์').replace('class="dg"', 'class="dg wires"');
  },
  // HQ กับสาขา (เฟสถัดไป)
  hq() {
    const B = [140, 400, 660];
    let o = '';
    B.forEach((bx) => {
      o += L([[380, 132], [380, 200], [bx - 16, 200], [bx - 16, 326]], 'g') + L([[bx + 16, 326], [bx + 16, 262], [420, 262], [420, 132]], 'b');
    });
    o += box(250, 30, 300, 102, 'building-2', 'HQ ส่วนกลาง', ['เมนูกลาง ราคาต่อสาขา', 'โปรโมชัน สมาชิก รายงานรวม'], 'b');
    o += box(20, 326, 240, 100, 'store', 'สาขาสยาม', ['ในห้าง · จ่ายก่อน']) + box(280, 326, 240, 100, 'store', 'สาขาบรรทัดทอง', ['2 ชั้น · คู่กันสองแบบ']) + box(540, 326, 240, 100, 'store', 'สาขาเชียงใหม่', ['ห้องแถว · จ่ายก่อน']);
    o += lab(250, 200, 'เมนู ราคา โปรโมชัน ส่งลง') + lab(560, 262, 'ยอดขาย ออเดอร์ ส่งขึ้น');
    o += T(400, 470, 'แต่ละสาขามีเครื่องแม่ข่ายของตัวเอง ขายต่อได้แม้ HQ ติดต่อไม่ได้', 'ts', 'middle') + T(400, 494, 'ชื่อสาขาและรูปแบบในผังนี้เป็นตัวอย่าง', 'ts', 'middle');
    return svg(800, 510, o, 'HQ ส่วนกลางกับสาขา');
  },
};

/* ---------- แปลง source ---------- */
let html = rd('index.src.html');
if (PUB) {
  html = swap(html, PUB.srcReplace, 'source');
  html = html.replace(/<section class="slide[^"]*"[^>]*>[\s\S]*?<\/section>\s*/g, (m) => (PUB.exclude || []).includes((/data-key="([^"]*)"/.exec(m.slice(0, m.indexOf('>'))) || [])[1]) ? '' : m);
}
// ภาพตู้ลายเส้น + หน้าจอแรกของตู้จริงวางทับพื้นที่จอ (x38 y34 w154 ใน viewBox 240×640)
const kiosk = (H) => { const k = H / 640; return `<div class="kio" style="width:${(240 * k).toFixed(1)}px;height:${H}px"><img src="@@kiosk" alt="ตู้สั่งอาหาร มีเครื่อง EDC ข้างตู้"><div class="ksc" style="left:${(38 * k).toFixed(1)}px;top:${(34 * k).toFixed(1)}px"><div data-mount="kiosk" data-screen="attract" data-w="${(154 * k).toFixed(1)}"></div></div></div>`; };
html = html.replace(/\{\{kiosk:(\d+)\}\}/g, (_, h) => kiosk(+h));
html = html.replace(/\{\{i:([a-z0-9-]+)\}\}/g, (_, n) => ic(n)).replace(/\{\{d:(\w+)\}\}/g, (_, n) => D[n]());
const secs = ['', 'ภาพรวมระบบ', 'อุปกรณ์', 'จำลองการทำงาน', 'การใช้งานแต่ละบทบาท'];
const PH = { mvp: '<span class="ph-tag ok">MVP เฟส 1</span>', next: '<span class="ph-tag">เฟสถัดไป</span>' };
if (PUB) Object.assign(PH, PUB.phase || {});
const list = [];
let n = 0;
html = html.replace(/<section class="slide([^"]*)"([^>]*)>([\s\S]*?)<\/section>/g, (_, cls, attr, body) => {
  n++;
  const g = (k) => (new RegExp(`data-${k}="([^"]*)"`).exec(attr) || [])[1] || '';
  const s = { n, title: g('title'), sub: g('sub'), sec: +g('sec') || 0, key: g('key'), phase: g('phase') };
  list.push(s);
  if (cls.includes('cover')) return `<section class="slide${cls}" id="s-${n}"${attr}>${body}</section>`;
  return `<section class="slide${cls}" id="s-${n}"${attr}><header class="hd"><div><div class="k">${s.sec ? `ส่วนที่ ${s.sec} · ${secs[s.sec]}` : 'ResFlow'}</div><h1>${s.title}${PH[s.phase] || ''}</h1></div><p>${s.sub}</p><img class="logo" src="@@at" alt="AndamanTech Smart Operations"></header><div class="bd">${body}</div><footer class="ft"><span>ResFlow · ระบบสั่งอาหารและจัดการร้านหลายสาขา</span><b>${n}</b></footer></section>`;
});
const groups = secs.map((t, i) => ({ t, i, l: list.filter((s) => s.sec === i) })).filter((x) => x.i);
const si = { 1: 'network', 2: 'tablet', 3: 'play', 4: 'users' };
html = html.replace('{{toc-slide}}', groups.map((x) => `<div class="card"><h3><span class="tile${x.i % 2 ? '' : ' b'}">${ic(si[x.i])}</span>${x.i}. ${x.t}</h3>${x.l.map((s) => `<a href="#s-${s.n}"><span>${s.title}</span><b>${s.n}</b></a>`).join('')}</div>`).join(''));
html = html.replace('{{toc-side}}', list.filter((s) => !s.sec).map((s) => `<a href="#s-${s.n}"><span>${s.n}</span><span>${s.title}</span></a>`).join('') + groups.map((x) => `<div class="sec">${x.i}. ${x.t}</div>${x.l.map((s) => `<a href="#s-${s.n}"><span>${s.n}</span><span>${s.title}</span></a>`).join('')}`).join(''));
html = html.replace('{{total}}', n);
const key = (k) => { const s = list.find((x) => x.key === k); if (!s) throw new Error('ไม่มีหน้า ' + k); return s.n; };
html = html.replace(/\{\{p:(\w+)\}\}/g, (_, k) => key(k));

/* ---------- สคริปต์: กฎจริงจาก shared/ + ตัวจำลอง ---------- */
const js = [path.join('..', 'shared', 'cf-flow.js'), path.join('..', 'shared', 'cf-slip-rules.js'), 'engine.js', 'sim.js', 'deck.js'].map(rd);
const appJs = js.slice(2).join('\n');
for (const m of appJs.matchAll(/'([a-z][a-z0-9]*(?:-[a-z0-9]+)*)'/g)) if (has(m[1])) used.add(m[1]);
for (const x of ['play', 'x', 'sun', 'moon', 'check', 'volume-2', 'volume-x']) used.add(x);
const ICONS = Object.fromEntries([...used].map((x) => [x, inner(x)]));
const art = fs.readFileSync(path.join(root, 'app', 'js', 'cf-kiosk-art.js'), 'utf8');
const SPRITE = (/SPRITE:\s*`([\s\S]*?)`,/.exec(art) || [])[1];
if (!SPRITE) throw new Error('หา SPRITE ใน cf-kiosk-art.js ไม่เจอ');
const IMG = { at: `data:image/png;base64,${b64('at.png')}`, logo: `data:image/png;base64,${b64('logo.png')}`, kiosk: `data:image/svg+xml;base64,${b64('kiosk-line.svg')}` };
if (PUB) for (const [k, f] of Object.entries(PUB.img || {})) IMG[k] = `data:image/${f.endsWith('.svg') ? 'svg+xml' : f.endsWith('.png') ? 'png' : 'jpeg'};base64,${fs.readFileSync(path.join(root, f)).toString('base64')}`;

/* ---------- รูปเมนูจริง (Canva AI) จาก app/img/menu ----------
   อ่านแผนที่ IMG ใน cf-data.js ชุดเดียวกับแอป รูปที่ทำใหม่จึงตามมาเองเมื่อ build ใหม่
   ย่อเหลือ 400px ก่อนฝัง เพราะในสไลด์รูปใหญ่สุดแค่ 400×300 (ต้นฉบับ 600px ทำให้ไฟล์บวมเปล่าๆ)
   ย่อด้วย @napi-rs/canvas ที่ติดตั้งอยู่ใน api/ ถ้ายังไม่ได้ npm install ใน api/ จะฝังต้นฉบับแทน */
const dataJs = fs.readFileSync(path.join(root, 'app', 'js', 'cf-data.js'), 'utf8');
const imgMap = /const IMG = \{([\s\S]*?)\};/.exec(dataJs);
if (!imgMap) throw new Error('หาแผนที่ IMG ใน cf-data.js ไม่เจอ');
const photoFiles = Object.fromEntries([...imgMap[1].matchAll(/'(P-[A-Z0-9]+)':\s*'([a-z0-9-]+)'/g)].map((x) => [x[1], x[2]]));
photoFiles.dinein = 'dinein'; photoFiles.takeaway = 'takeaway';
let canvas = null;
try { canvas = createRequire(path.join(root, 'api', 'package.json'))('@napi-rs/canvas'); } catch { console.warn('ไม่มี @napi-rs/canvas ใน api/ — ฝังรูปขนาดเต็ม'); }
const PHOTO = {};
for (const [k, f] of Object.entries(photoFiles)) {
  const p = path.join(root, 'app', 'img', 'menu', f + '.jpg');
  if (!fs.existsSync(p)) { console.warn('ไม่มีรูป', f + '.jpg — ใช้ภาพวาดแทน'); continue; }
  let buf = fs.readFileSync(p);
  if (canvas) {
    const im = await canvas.loadImage(buf), s = Math.min(1, 400 / Math.max(im.width, im.height));
    const c = canvas.createCanvas(Math.round(im.width * s), Math.round(im.height * s));
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    buf = c.toBuffer('image/jpeg', 78);
  }
  PHOTO[k] = `data:image/jpeg;base64,${buf.toString('base64')}`;
}
const font = (f, u) => `@font-face{font-family:Anuphan;font-weight:400 700;font-display:block;src:url(data:font/woff2;base64,${b64(f)}) format("woff2");unicode-range:${u}}`;
const css = font('th.woff2', 'U+02D7,U+0303,U+0331,U+0E01-0E5B,U+200C-200D,U+25CC') + font('la.woff2', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-200B,U+200E-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215') + rd('deck.css') + rd('rf.css');
html = html.replace(/src="@@(\w+)"/g, 'data-img="$1"');
html = html.replace('/*CSS*/', () => css).replace('/*JS*/', () => `(()=>{const IMG=${JSON.stringify(IMG)},PHOTO=${JSON.stringify(PHOTO)},ICONS=${JSON.stringify(ICONS)},ART_SPRITE=${JSON.stringify(SPRITE)};document.querySelectorAll('[data-img]').forEach(e=>{e.src=IMG[e.dataset.img]});\n${js.join('\n')}\n})();`);
const left = html.match(/\{\{[^}]+\}\}/); if (left) throw new Error('แทนค่าไม่ครบ ' + left[0]);
if (PUB) html = swap(html, PUB.replace, 'output');
const out = PUB ? path.join(root, PUB.out) : path.join(root, 'นำเสนอระบบ-ResFlow.html');
if (PUB) fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, html);
console.log(n, 'สไลด์', (html.length / 1e6).toFixed(2), 'MB →', out);

if (process.argv.includes('--pdf')) {
  const pdf = out.replace('.html', '.pdf');
  execFileSync('C:/Program Files/Google/Chrome/Application/chrome.exe', ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--generate-pdf-document-outline', '--virtual-time-budget=4000', `--print-to-pdf=${pdf}`, pathToFileURL(out).href], { stdio: 'ignore' });
  console.log('PDF', (fs.statSync(pdf).size / 1e6).toFixed(2), 'MB');
}
