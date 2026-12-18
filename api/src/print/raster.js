/**
 * ResFlow — วาดเอกสารลงบิตแมปสำหรับเครื่องพิมพ์ความร้อน
 * ══════════════════════════════════════════════════════════════════
 * ที่ 203 dpi (มาตรฐานของเครื่องพิมพ์ใบเสร็จ):
 *   กระดาษ 58 มม. → พิมพ์ได้จริงราว 48 มม. = 384 จุด
 *   กระดาษ 80 มม. → พิมพ์ได้จริงราว 72 มม. = 576 จุด
 *
 * ★ 58 มม. ไม่ใช่ 80 มม. ที่ย่อลง — พื้นที่แคบกว่าจนต้องจัดบรรทัดคนละแบบ
 *   ชื่อสินค้าต้องขึ้นบรรทัดของตัวเอง และใช้ตัวย่อของตัวเลือก
 *   **ยกเว้นสลิปครัว ที่ต้องสะกดเต็มคำเสมอ** เพราะครัวใช้ตัดสินใจผลิต
 *   อ่านผิดหนึ่งคำแปลว่าทำผิดหนึ่งแก้ว
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { createCanvas, GlobalFonts, loadImage } = require('@napi-rs/canvas');

/* โลโก้ร้านบนใบที่ลูกค้าถือ — ค่าตั้ง brandLogo เป็นไฟล์ใต้ app/ หรือ data URL
   โหลดก่อนวาด (ถอดรูปเป็นงาน async) · หาไม่เจอ/เสีย = พิมพ์ไม่มีโลโก้ ห้ามทำให้ใบไม่ออก */
const APP_DIR = path.join(__dirname, '..', '..', '..', 'app');
const logos = new Map();
async function loadLogo(src) {
    try {
        const s = String(src || '').trim();
        if (!s) return null;
        let key = s, read;
        if (s.startsWith('data:image/')) read = () => Buffer.from(s.slice(s.indexOf(',') + 1), 'base64');
        else {
            const file = path.resolve(APP_DIR, s.replace(/^\/?(app\/)?/, ''));
            if (!file.startsWith(APP_DIR + path.sep)) return null;      // ลิงก์ภายนอก/นอกโฟลเดอร์ ไม่โหลด
            key = file + ':' + fs.statSync(file).mtimeMs;
            read = () => fs.readFileSync(file);
        }
        if (!logos.has(key)) logos.set(key, await loadImage(read()));
        return logos.get(key);
    } catch (err) {
        console.warn('[print] โหลดโลโก้ไม่ได้:', err.message);
        return null;
    }
}

const WIDTH = { '58mm': 384, '80mm': 576 };

/** ความละเอียดจากจำนวนจุด — 512/360 = เครื่อง 180 dpi (Epson รุ่นใหญ่) · นอกนั้น 203 dpi */
const dpiOf = (dots) => (dots === 512 || dots === 360 ? 180 : 203);

/** ความกว้างจริงบนกระดาษ (มม.) ของภาพกว้าง dots จุด — ใช้ตอนเบราว์เซอร์พิมพ์ภาพแทนเครื่องพิมพ์ */
const mmOf = (dots) => Math.round(dots / dpiOf(dots) * 25.4 * 10) / 10;

const SEGMENTER = new Intl.Segmenter('th', { granularity: 'word' });
const GRAPHEMES = new Intl.Segmenter('th', { granularity: 'grapheme' });

/** ฟอนต์ไทยที่ใช้ได้ เรียงตามความชอบ — เลือกตัวแรกที่เครื่องมีจริง */
const THAI_FONTS = ['Leelawadee UI', 'TH SarabunPSK', 'Tahoma', 'Leelawadee', 'Angsana New'];
let FONT = null;
function fontFamily() {
    if (FONT) return FONT;
    const have = new Set(GlobalFonts.families.map((f) => f.family));
    FONT = THAI_FONTS.find((f) => have.has(f)) || 'sans-serif';
    if (FONT === 'sans-serif') {
        console.warn('[print] ไม่พบฟอนต์ไทยในเครื่อง — ใบเสร็จอาจเป็นสี่เหลี่ยม');
    }
    return FONT;
}

/**
 * ตัวช่วยวาดแบบไหลลงทีละบรรทัด
 * วาดสองรอบ: รอบแรกวัดความสูงที่ต้องใช้ รอบสองวาดจริง
 * เพราะกระดาษม้วนไม่มีความสูงตายตัว ต้องรู้ก่อนว่าจะยาวเท่าไหร่
 */
/**
 * ขนาดตัวอักษรที่ส่งเข้ามาคิดเป็นจุดที่ 180 dpi ทุกใบ (เหมือน cafeflow) แล้วปรับตาม dpi จริง
 * ของเครื่อง (จากความกว้างจุด) ตอนวาด — เครื่อง 180 dpi จึงได้ตัวหนังสือขนาดจริงบนกระดาษเท่ากัน
 * native = วาดตามจุดจริงไม่ปรับ (ใบทดสอบ — กรอบกับไม้บรรทัดต้องตรงจุดของหัวพิมพ์)
 */
function createSheet(widthDots, { native = false } = {}) {
    const measure = createCanvas(1, 1).getContext('2d');
    let y = 0;
    const ops = [];
    const k = native ? 1 : dpiOf(widthDots) / 180;
    const sheetW = widthDots / k;
    const pad = Math.round(sheetW * 0.03);
    const inner = sheetW - pad * 2;

    const api = {
        get y() { return y; },
        gap(px) { y += px; return api; },

        line(text, o = {}) {
            const size = o.size || 22;
            const weight = o.bold ? '700 ' : '';
            const align = o.align || 'left';
            ops.push({ t: 'text', text: String(text), size, weight, align, y, pad, inner });
            y += Math.round(size * (o.lh || 1.45));
            return api;
        },

        /**
         * ข้อความยาวที่ต้องอ่านครบทุกคำ — ตัดขึ้นบรรทัดใหม่ตามคำไทย (Intl.Segmenter) ไม่ตัดทิ้ง
         * hang = ระยะเยื้องของบรรทัดต่อ ๆ ไป · right = ข้อความชิดขวาบนบรรทัดแรก (เช่น ราคา)
         */
        wrap(text, o = {}) {
            const size = o.size || 22;
            const weight = o.bold ? '700 ' : '';
            const indent = o.indent || 0;
            measure.font = `${weight}${size}px "${fontFamily()}"`;
            const hang = typeof o.hang === 'string' ? measure.measureText(o.hang).width : (o.hang || 0);
            const right = o.right != null ? String(o.right) : null;
            const reserve = right ? measure.measureText(right).width + 14 : 0;

            const words = [...SEGMENTER.segment(String(text))].map((x) => x.segment);
            const lines = [];
            let cur = '';
            const room = () => inner - indent - (lines.length ? hang : reserve);
            for (const w of words) {
                if (!cur && !w.trim()) continue;
                if (measure.measureText(cur + w).width <= room()) { cur += w; continue; }
                if (cur) { lines.push(cur.trimEnd()); cur = ''; if (!w.trim()) continue; }
                for (const g of [...GRAPHEMES.segment(w)].map((x) => x.segment)) {
                    if (cur && measure.measureText(cur + g).width > room()) { lines.push(cur); cur = ''; }
                    cur += g;
                }
            }
            if (cur.trim()) lines.push(cur.trimEnd());

            lines.forEach((ln, i) => {
                const off = indent + (i ? hang : 0);
                if (i === 0 && right) {
                    ops.push({ t: 'row', left: ln, right, size, weight, y, pad: pad + off, inner: inner - off });
                } else {
                    ops.push({ t: 'text', text: ln, size, weight, align: o.align || 'left', y,
                               pad: pad + off, inner: inner - off });
                }
                y += Math.round(size * (o.lh || 1.3));
            });
            if (lines.length) y += Math.round(size * ((o.lh || 1.45) - (o.lh || 1.3)));
            return api;
        },

        /** กรอบเส้นประตัวหนา — สิ่งที่ห้ามพลาดบนสลิป เช่น สถานะการจ่าย (ร้านไม่เอาแถบดำทึบ) */
        boxed(text, o = {}) {
            let size = o.size || 24;
            const weight = o.bold === false ? '' : '700 ';
            measure.font = `${weight}${size}px "${fontFamily()}"`;
            const tw = measure.measureText(String(text)).width;
            if (tw > inner - 12) size = Math.floor(size * (inner - 12) / tw);
            const h = Math.round(size * 1.55);
            ops.push({ t: 'boxed', text: String(text), size, weight, y, h, pad, inner });
            y += h + (o.after != null ? o.after : 8);
            return api;
        },

        /** ซ้าย-ขวาในบรรทัดเดียว เช่น ชื่อรายการกับราคา */
        row(left, right, o = {}) {
            const size = o.size || 22;
            ops.push({ t: 'row', left: String(left), right: String(right),
                       size, weight: o.bold ? '700 ' : '', y, pad, inner });
            y += Math.round(size * (o.lh || 1.45));
            return api;
        },

        /** เส้นคั่นเป็นเส้นประเสมอ */
        rule() {
            ops.push({ t: 'rule', y, pad, inner });
            y += 14;
            return api;
        },

        /** รูปกลางกระดาษ (โลโก้) — กว้างเป็นสัดส่วนของพื้นที่พิมพ์ · ไม่มีรูปก็ข้าม */
        image(img, o = {}) {
            if (!img || !img.width) return api;
            const w = Math.round(inner * (o.ratio || 0.42));
            const h = Math.round(w * img.height / img.width);
            ops.push({ t: 'image', img, y, x: pad + (inner - w) / 2, w, h });
            y += h + 6;
            return api;
        },

        /**
         * QR กลางกระดาษ — วาดเป็นจุดดำล้วนเอง ไม่ย่อ/ขยายภาพ (เครื่องพิมพ์ความร้อนจะเบลอ)
         * ขนาดโมดูลเป็นจำนวนเต็มจุด และมีขอบขาว 4 โมดูลตามมาตรฐาน ให้มือถือสแกนติดง่าย
         */
        qr(text, o = {}) {
            const m = require('qrcode').create(String(text), { errorCorrectionLevel: o.ecl || 'M' }).modules;
            const quiet = 4;
            // คิดเป็นจุดจริงของหัวพิมพ์ (ไม่ผ่านการปรับสเกล) แล้วค่อยแปลงกลับเป็นหน่วยของแผ่น
            const target = o.size ? Math.round(o.size * k) : Math.round(inner * k * 0.72);
            const cell = Math.max(2, Math.floor(target / (m.size + quiet * 2)));
            const side = cell * (m.size + quiet * 2);
            ops.push({ t: 'qr', y: Math.round(y * k), cell, quiet, size: m.size, data: m.data,
                       x: Math.round((widthDots - side) / 2) });
            y += Math.ceil(side / k) + 6;
            return api;
        },

        render() {
            const height = Math.ceil(Math.max(8, y + pad) * k);
            // ปัดความสูงขึ้นให้ลงตัว เผื่อการซอยแถบของ GS v 0
            const canvas = createCanvas(widthDots, height);
            const c = canvas.getContext('2d');
            c.fillStyle = '#fff';
            c.fillRect(0, 0, widthDots, height);
            c.fillStyle = '#000';
            c.textBaseline = 'top';
            c.setTransform(k, 0, 0, k, 0, 0);
            const fam = fontFamily();

            for (const op of ops) {
                if (op.t === 'qr') {
                    c.setTransform(1, 0, 0, 1, 0, 0);     // QR วาดเป็นจุดจริง ไม่ปรับสเกล
                    for (let r = 0; r < op.size; r++) {
                        for (let col = 0; col < op.size; col++) {
                            if (op.data[r * op.size + col]) {
                                c.fillRect(op.x + (col + op.quiet) * op.cell, op.y + (r + op.quiet) * op.cell,
                                           op.cell, op.cell);
                            }
                        }
                    }
                    c.setTransform(k, 0, 0, k, 0, 0);
                    continue;
                }
                if (op.t === 'image') {
                    c.drawImage(op.img, op.x, op.y, op.w, op.h);
                    continue;
                }
                if (op.t === 'boxed') {
                    c.save();
                    c.setLineDash([6, 5]);
                    c.strokeStyle = '#000';
                    c.lineWidth = 2;
                    c.strokeRect(op.pad + 1, op.y + 1, op.inner - 2, op.h - 2);
                    c.restore();
                    c.font = `${op.weight}${op.size}px "${fam}"`;
                    const bw = c.measureText(op.text).width;
                    c.fillText(op.text, op.pad + (op.inner - bw) / 2, op.y + (op.h - op.size * 1.12) / 2);
                    continue;
                }
                if (op.t === 'rule') {
                    c.save();
                    c.setLineDash([6, 5]);
                    c.strokeStyle = '#000';
                    c.lineWidth = 2;
                    c.beginPath();
                    c.moveTo(op.pad, op.y + 6);
                    c.lineTo(op.pad + op.inner, op.y + 6);
                    c.stroke();
                    c.restore();
                    continue;
                }
                c.font = `${op.weight}${op.size}px "${fam}"`;
                if (op.t === 'text') {
                    const w = c.measureText(op.text).width;
                    const x = op.align === 'center' ? op.pad + (op.inner - w) / 2
                            : op.align === 'right' ? op.pad + op.inner - w : op.pad;
                    c.fillText(op.text, x, op.y);
                } else {
                    const rw = c.measureText(op.right).width;
                    // ชื่อยาวเกินต้องถูกตัด ไม่ใช่ทับราคา — ราคาคือสิ่งที่ห้ามอ่านผิด
                    let left = op.left;
                    const room = op.inner - rw - 10;
                    while (left.length > 1 && c.measureText(left).width > room) {
                        left = left.slice(0, -1);
                    }
                    if (left !== op.left) left = left.slice(0, -1) + '…';
                    c.fillText(left, op.pad, op.y);
                    c.fillText(op.right, op.pad + op.inner - rw, op.y);
                }
            }
            return { canvas, width: widthDots, height };
        },
    };
    return api;
}

/**
 * แปลงภาพเป็นบิตแมป 1 บิต (1 = จุดดำ)
 * ใช้เกณฑ์ตัดง่าย ๆ ไม่ทำ dithering เพราะเอกสารเป็นตัวอักษรล้วน
 * dithering จะทำให้ตัวหนังสือเล็กอ่านยากขึ้นแทนที่จะดีขึ้น
 */
function toBits(canvas, width, height) {
    const data = canvas.getContext('2d').getImageData(0, 0, width, height).data;
    const bytesPerRow = width / 8;
    const out = Buffer.alloc(bytesPerRow * height, 0);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = (y * width + x) * 4;
            // ถ่วงน้ำหนักตามการรับรู้ความสว่างของตา
            const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            // เกณฑ์ 200 ไม่ใช่ 128 (เหมือน cafeflow) — สระ/วรรณยุกต์ของตัวเล็กเป็นเส้นบางที่ขอบเทา ๆ
            // ตัดที่ 128 แล้ว ำ ี ่ หายบนใบพิมพ์ (ชำระ→ช่าระ, ที่→ที)
            if (lum < 200) out[y * bytesPerRow + (x >> 3)] |= 0x80 >> (x & 7);
        }
    }
    return out;
}

/**
 * แถวจากฐานเป็น snake_case ส่วนรูปทรงที่หน้าเว็บใช้เป็น camelCase
 * ตัวช่วยนี้รับได้ทั้งสองแบบ — เคยพลาดตรงนี้จนเลขออเดอร์บนสลิปครัวเป็น
 * "undefined" ซึ่งเป็นสิ่งเดียวที่ครัวใช้จับคู่ตั๋วกับลูกค้า
 */
const pick = (o, ...keys) => {
    for (const k of keys) if (o && o[k] != null && o[k] !== '') return o[k];
    return null;
};

const money = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2,
                                                             maximumFractionDigits: 2 });
const clock = (d) => new Date(d).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit',
                                                               second: '2-digit', hour12: false });
const dateTime = (d) => new Date(d).toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });

const SERVE = { HOT: 'ร้อน', ICED: 'เย็น', FRAPPE: 'ปั่น' };
const diningText = (order) => (pick(order, 'diningOption', 'dining_option') === 'TAKE_AWAY' ? 'กลับบ้าน' : 'ทานที่ร้าน');

/**
 * หัวใบที่ใช้ร่วมกัน: โลโก้ → ชื่อร้าน → ที่อยู่ → เบอร์โทร
 * โลโก้มีชื่อร้านอยู่แล้ว — พิมพ์ชื่อเป็นตัวหนังสือเฉพาะตอนไม่มีโลโก้ หรือใบที่ต้องมีชื่อ (ใบเสร็จ)
 */
function shopHead(s, { branch, settings, logo, ratio = 0.34, withName = false }) {
    if (logo) s.image(logo, { ratio });
    const name = (branch && branch.name_th) || '';
    if (name && (withName || !logo)) s.wrap(name, { size: 26, bold: true, align: 'center', lh: 1.3 });
    if (branch && branch.address) s.wrap(branch.address, { size: 18, align: 'center', lh: 1.35 });
    const phone = String((settings && settings.shopPhone) || '').trim();
    if (phone) s.line('โทร ' + phone, { size: 17, align: 'center' });
    s.gap(4);
}

/** หมายเลขคิวตัวใหญ่ คั่นด้วยเส้นประบน-ล่าง */
function queueNumber(s, no, size = 104) {
    s.line('หมายเลขคิว', { size: 21, align: 'center' });
    s.line(no, { size, bold: true, align: 'center', lh: 1.15 });
    s.rule();
}

/** บรรทัด "1 ธ.ค. 2569 ······ 12:28 น." */
function dateRow(s, when, size = 21) {
    const at = new Date(when || Date.now());
    s.row(at.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' }),
          at.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false }) + ' น.',
          { size });
}

/* ══════════════════════════════════════════════════════════════════
   สลิปครัว (§19) — สะกดเต็มคำเสมอ ไม่ว่ากระดาษจะแคบแค่ไหน
   ══════════════════════════════════════════════════════════════════ */
function kitchenSlip({ order, items, station, stationLabel, width = '58mm', roundNo, dots, branch, settings }) {
    const W = dots || WIDTH[width] || WIDTH['58mm'];
    const s = createSheet(W);
    const big = 26;
    const sent = pick(order, 'sentAt', 'sent_at', 'createdAt', 'created_at') || Date.now();
    const kiosk = pick(order, 'kioskId', 'kiosk_id');

    shopHead(s, { branch, settings });      // ใบครัวไม่พิมพ์โลโก้ — ประหยัดกระดาษ
    s.wrap('ใบครัว · ' + (stationLabel || station), { size: big + 4, bold: true, align: 'center', lh: 1.35 });
    const takeAway = pick(order, 'diningOption', 'dining_option') === 'TAKE_AWAY';
    const where = [takeAway ? null : 'ทานที่ร้าน', kiosk].filter(Boolean).join(' · ');
    if (where) s.line(where, { size: 20, align: 'center' });
    // กลับบ้านมีกรอบ — ครัวต้องเห็นก่อนจัดจาน
    if (takeAway) s.boxed('กลับบ้าน', { size: big + 4 });
    // โต๊ะ: บิลเปิดโต๊ะพิมพ์ "โต๊ะ A3 · รอบ 2" · บิลจ่ายก่อนที่ลูกค้ากรอกเลขโต๊ะ/ป้าย พิมพ์ "ส่งที่ 12"
    const table = pick(order, 'tableLabel', 'table_label');
    const openTable = pick(order, 'serviceMode', 'service_mode') === 'OPEN_TABLE';
    // บิลเปิดโต๊ะที่ยังไม่ผูกโต๊ะ (รับออเดอร์ล่วงหน้า): ไม่มีโต๊ะให้พิมพ์ → พิมพ์รอบ + ชื่อลูกค้า (เลขคิวพิมพ์ด้านล่างอยู่แล้ว)
    const custName = pick(order, 'customerName', 'customer_name');
    if (table || openTable) {
        const txt = openTable ? (table ? `โต๊ะ ${table} · รอบ ${roundNo || 1}` : `รอบ ${roundNo || 1}`) : `ส่งที่ ${table}`;
        s.line(txt, { size: big + 4, bold: true, align: 'center' });
    }
    if (custName) s.wrap('คุณ ' + custName, { size: big, bold: true, align: 'center', lh: 1.35 });
    s.rule();
    queueNumber(s, pick(order, 'orderNo', 'order_no') || '—', 88);

    for (const it of items) {
        const qty = `${it.qty}× `;
        s.wrap(qty + pick(it, 'nameSnapshot', 'name_snapshot'), { size: big, bold: true, hang: qty, lh: 1.35 });
        const serve = SERVE[pick(it, 'serveType', 'serve_type')];
        if (serve) s.line('แบบ: ' + serve, { size: 21 });
        for (const m of it.mods || []) s.wrap('• ' + m.label, { size: 21, indent: 24, hang: '• ' });  // เต็มคำเสมอ
        s.gap(6);
    }

    s.rule();
    const count = items.reduce((n, it) => n + (Number(it.qty) || 0), 0);
    s.row(`รวม ${count} รายการ`, 'พิมพ์ ' + clock(Date.now()), { size: 18 });
    // วันที่ของออเดอร์ (ไม่ใช่วันพิมพ์) — เลขคิววนใหม่ทุกวัน เก็บสลิปไว้ค้นย้อนหลังต้องรู้ว่าวันไหน
    dateRow(s, sent, 20);
    const { canvas, height } = s.render();
    return { bitmap: toBits(canvas, W, height), width: W, height, canvas };
}

/* ══════════════════════════════════════════════════════════════════
   ใบเสร็จรับเงิน — บรรทัดภาษีมีเฉพาะร้านที่จด VAT (branch.vat_registered)
   ══════════════════════════════════════════════════════════════════ */
function receipt({ order, items, payment, branch, width = '80mm', cashier, dots, settings, logo, queueBlock }) {
    const W = dots || WIDTH[width] || WIDTH['80mm'];
    const narrow = W < 512;      // 58 มม. = 384/360 จุด · 512 คือ 80 มม. ที่ 180 dpi
    const s = createSheet(W);
    const base = narrow ? 21 : 23;

    shopHead(s, { branch, settings, logo, withName: true });
    if (branch.tax_id) s.line('เลขประจำตัวผู้เสียภาษี ' + branch.tax_id, { size: 17, align: 'center' });
    // ร้านจด VAT = ใบกำกับภาษีอย่างย่อ: เลขที่ต้องไม่ซ้ำ (เลขคิววนใหม่ทุกวัน จึงใช้รหัสบิล)
    const vat = !!branch.vat_registered;
    s.wrap(vat ? 'ใบเสร็จรับเงิน/ใบกำกับภาษีอย่างย่อ' : 'ใบเสร็จรับเงิน',
           { size: base + 4, bold: true, align: 'center', lh: 1.35 });
    s.line(diningText(order), { size: base, align: 'center' });
    s.rule();
    const queueNo = pick(order, 'orderNo', 'order_no') || '—';
    // ใบเสร็จจากคีออสก์: ลูกค้าไม่มีใบรับออเดอร์แยก — เลขคิวต้องเด่นที่สุดในใบ
    if (queueBlock) queueNumber(s, queueNo, narrow ? 80 : 104);
    if (vat) {
        s.wrap('เลขที่ ' + (order.id || queueNo), { size: narrow ? 17 : 19 });
        s.row('คิว', queueNo, { size: base });
    } else if (!queueBlock) {
        s.row('เลขที่', queueNo, { size: base });
    }
    if (cashier) s.row('พนักงาน', cashier, { size: base });
    s.rule();

    for (const it of items) {
        const serve = SERVE[pick(it, 'serveType', 'serve_type')];
        const name = pick(it, 'nameSnapshot', 'name_snapshot') + (serve ? ` (${serve})` : '');
        const qty = `${it.qty}× `;
        s.wrap(qty + name, { size: base, hang: qty, right: money(it.qty * it.unit_price), lh: 1.35 });
        // ใบเสร็จใช้ตัวย่อได้ ต่างจากสลิปครัว
        const mods = (it.mods || []).map((m) => pick(m, 'shortLabel', 'short_label', 'label')).filter(Boolean);
        if (mods.length) s.wrap(mods.join(' · '), { size: narrow ? 17 : 18, indent: 30 });
    }

    s.rule();
    const discount = Number(order.discount || 0);
    if (discount > 0) {
        s.row('รวมก่อนลด', money(Number(order.total) + discount), { size: base });
        s.row('ส่วนลด', '-' + money(discount), { size: base });
    }
    s.row('รวมทั้งสิ้น', '฿' + money(order.total), { size: base + 6, bold: true });
    if (vat) {
        const rate = Number(branch.vat_percent ?? 7);
        const tax = Math.round(Number(order.total) * rate / (100 + rate) * 100) / 100;
        s.row('มูลค่าก่อนภาษี', money(Number(order.total) - tax), { size: narrow ? 17 : 19 });
        s.row(`ภาษีมูลค่าเพิ่ม ${rate}%`, money(tax), { size: narrow ? 17 : 19 });
        s.line('ราคารวมภาษีมูลค่าเพิ่มแล้ว', { size: narrow ? 17 : 18, align: 'center' });
    }
    if (payment) {
        s.gap(4);
        s.row(payment.method === 'CASH' ? 'เงินสด' : 'QR พร้อมเพย์', '฿' + money(payment.amount), { size: base });
        if (payment.received != null) {
            s.row('รับมา', '฿' + money(payment.received), { size: base });
            s.row('เงินทอน', '฿' + money(pick(payment, 'change', 'change_amount')), { size: base, bold: true });
        }
        if (payment.ref) s.wrap('อ้างอิง ' + payment.ref, { size: 17 });
    }
    s.rule();
    dateRow(s, pick(order, 'paidAt', 'paid_at', 'createdAt', 'created_at'), base);
    s.gap(6);
    s.line('ขอบคุณที่ใช้บริการ', { size: base, align: 'center' });
    if (queueBlock) {
        const tbl = pick(order, 'tableLabel', 'table_label');
        s.wrap(tbl ? 'นั่งรอได้เลย พนักงานจะนำอาหารไปเสิร์ฟ' : 'รอเรียกหมายเลขที่จอ แล้วรับที่เคาน์เตอร์',
               { size: narrow ? 17 : 19, align: 'center' });
    }
    // ข้อความท้ายใบเสร็จที่ร้านตั้ง (≤ 4 บรรทัด)
    String((settings && settings.receiptFooter) || '').split(/\r?\n/).map((x) => x.trim()).filter(Boolean).slice(0, 4)
        .forEach((x) => s.wrap(x, { size: narrow ? 17 : 18, align: 'center' }));
    const rp = pick(order, 'reprintCount', 'reprint_count');
    if (rp > 0) {
        s.line(`(พิมพ์ซ้ำครั้งที่ ${rp})`, { size: 17, align: 'center' });
    }

    const { canvas, height } = s.render();
    return { bitmap: toBits(canvas, W, height), width: W, height, canvas };
}

/* ══════════════════════════════════════════════════════════════════
   ใบ QR ประจำการเข้าร้าน — พิมพ์ตอนเปิดโต๊ะ แจกลูกค้า
   ลูกค้าสแกนเพื่อดูบิล/สั่งเพิ่ม · ยื่นที่แคชเชียร์เพื่อสแกนปิดบิล
   ══════════════════════════════════════════════════════════════════ */
function visitSlip({ shop, tableLabel, orderNo, openedAt, guests, url, width = '80mm', allowOrdering = true, dots, logo }) {
    const W = dots || WIDTH[width] || WIDTH['80mm'];
    const narrow = W < 512;      // 58 มม. = 384/360 จุด · 512 คือ 80 มม. ที่ 180 dpi
    const s = createSheet(W);
    const big = narrow ? 28 : 34;

    s.image(logo);
    if (shop) s.line(shop, { size: narrow ? 22 : 26, bold: true, align: 'center' });
    s.line(`โต๊ะ ${tableLabel || '—'}`, { size: big + 8, bold: true, align: 'center' });
    s.line(`บิล ${orderNo || '—'} · เปิด ${clock(openedAt || Date.now())}` + (guests ? ` · ${guests} คน` : ''),
           { size: narrow ? 18 : 20, align: 'center' });
    s.gap(6);
    s.qr(url);
    s.line(allowOrdering ? 'สแกนเพื่อสั่งเพิ่มและดูบิล' : 'สแกนเพื่อดูบิลและเรียกเก็บเงิน',
           { size: narrow ? 20 : 22, bold: true, align: 'center' });
    s.line('ชำระเงิน: ยื่นใบนี้ที่แคชเชียร์', { size: narrow ? 20 : 22, align: 'center' });
    s.rule();
    s.wrap('ใบนี้ใช้ได้เฉพาะการมาครั้งนี้ · ปิดบิลแล้วใช้ไม่ได้', { size: narrow ? 16 : 18, align: 'center' });
    const { canvas, height } = s.render();
    return { bitmap: toBits(canvas, W, height), width: W, height, canvas };
}

/* ══════════════════════════════════════════════════════════════════
   บัตรคิวของคีออสก์ (ใบรับออเดอร์) — พิมพ์ตอนลูกค้าสั่งเสร็จ
   เลขคิวใหญ่ที่สุดในใบ · "ยังไม่ได้จ่าย" เป็นแถบดำ ห้ามมองข้าม · จ่ายแล้วบอกวิธีจ่ายใต้ยอดรวม
   ══════════════════════════════════════════════════════════════════ */
const TICKET_UNPAID = {
    CASH:    ['กรุณาชำระเงินที่เคาน์เตอร์', 'แสดงใบนี้กับพนักงาน'],
    REVIEW:  ['ส่งสลิปแล้ว รอพนักงานตรวจสอบ', 'ตรวจเสร็จแล้วส่งเข้าครัวทันที'],
    TIMEOUT: ['กรุณาติดต่อพนักงานที่เคาน์เตอร์', 'แสดงใบนี้กับพนักงาน'],
};

/** "ชำระแล้ว · QR ร้าน · ตรวจสลิปแล้ว" — บอกเฉพาะที่รู้จากการรับเงินจริง */
function paidText(p) {
    if (!p) return 'ชำระแล้ว';
    const how = p.method === 'CASH' ? 'เงินสด'
        : p.method === 'QR' ? (p.provider ? 'QR พร้อมเพย์' : 'QR ร้าน')
        : p.method === 'CARD' ? 'บัตร' : null;
    const slip = p.method === 'QR' && !p.provider && p.slipChecked ? 'ตรวจสลิปแล้ว' : null;
    return ['ชำระแล้ว', how, slip].filter(Boolean).join(' · ');
}

/** ราคาบนใบรับออเดอร์ — บาทถ้วนไม่ต้องมี .00 */
const shortMoney = (n) => (Number.isInteger(Number(n)) ? Number(n).toLocaleString('th-TH') : money(n));

function kioskTicket({ order, items, branch, kind, width = '80mm', dots, settings, copy, logo, payment }) {
    const W = dots || WIDTH[width] || WIDTH['80mm'];
    const s = createSheet(W);
    const title = 30, base = 25, small = 21;
    const table = pick(order, 'tableLabel', 'table_label');
    const dining = diningText(order);

    shopHead(s, { branch, settings, logo });
    s.wrap('ใบรับออเดอร์ · ' + dining, { size: title, bold: true, align: 'center', lh: 1.35 });
    if (copy) s.line('(สำเนา)', { size: small, bold: true, align: 'center' });
    if (table) s.line('ส่งที่โต๊ะ ' + table, { size: base, bold: true, align: 'center' });
    s.rule();
    queueNumber(s, pick(order, 'orderNo', 'order_no') || '—');

    for (const it of items) {
        const qty = `${it.qty}× `;
        s.wrap(qty + (pick(it, 'nameSnapshot', 'name_snapshot') || ''),
               { size: base, hang: qty, right: shortMoney(it.qty * pick(it, 'unitPrice', 'unit_price')), lh: 1.35 });
        const serve = SERVE[pick(it, 'serveType', 'serve_type')];
        const mods = [serve, ...(it.mods || []).map((m) => m.label)].filter(Boolean);
        if (mods.length) s.wrap(mods.join(' · '), { size: 20, indent: 30, lh: 1.35 });
        s.gap(2);
    }
    s.rule();
    s.row('รวม', '฿' + shortMoney(order.total), { size: base + 8, bold: true, lh: 1.4 });
    if (kind === 'PAID') {
        s.wrap(paidText(payment), { size: small });
    } else {
        const [head, sub] = TICKET_UNPAID[kind] || TICKET_UNPAID.CASH;
        s.gap(4);
        s.boxed(head, { size: 23 });
        s.wrap(sub, { size: small, align: 'center' });
    }
    s.rule();

    dateRow(s, pick(order, 'createdAt', 'created_at'), small);
    if (kind === 'PAID') {
        s.gap(6);
        s.wrap(table ? 'นั่งรอได้เลย พนักงานจะนำอาหารไปเสิร์ฟ' : 'รอเรียกหมายเลขที่จอ แล้วรับที่เคาน์เตอร์',
               { size: small, align: 'center' });
    }
    const foot = String((settings && settings.receiptFooter) || '').trim().split(/\r?\n/)[0];
    if (foot) { s.gap(4); s.wrap(foot, { size: small, align: 'center' }); }
    s.gap(4);

    const { canvas, height } = s.render();
    return { bitmap: toBits(canvas, W, height), width: W, height, canvas };
}

/**
 * บิตแมป 1 บิตที่จะส่งเข้าเครื่องพิมพ์ → PNG สำหรับพรีวิวบนจอ
 * วาดจาก "บิตแมป" ไม่ใช่ canvas ต้นฉบับ — พรีวิวจึงเหมือนกระดาษจริง
 */
function bitsToPng(bits, width, height) {
    const canvas = createCanvas(width, height);
    const ctx = canvas.getContext('2d');
    const img = ctx.createImageData(width, height);
    const bytesPerRow = width / 8;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const on = bits[y * bytesPerRow + (x >> 3)] & (0x80 >> (x & 7));
            const i = (y * width + x) * 4;
            const v = on ? 0 : 255;
            img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v; img.data[i + 3] = 255;
        }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toBuffer('image/png');
}

/* ══════════════════════════════════════════════════════════════════
   ใบทดสอบเครื่องพิมพ์ — ตอนติดตั้ง ไม่ต้องสั่งออเดอร์จริง
   กรอบรอบใบ = ความกว้างที่ตั้งไว้พอดี · ไม้บรรทัดด้านบนขีดละ 1 มม.
   ══════════════════════════════════════════════════════════════════ */
function testPage({ name, conn, width = '80mm', dots }) {
    const W = dots || WIDTH[width] || WIDTH['80mm'];
    const dpi = dpiOf(W);
    const base = 19;
    const s = createSheet(W, { native: true });

    s.gap(46);
    s.line('ทดสอบเครื่องพิมพ์', { size: 26, bold: true, align: 'center' });
    s.line(name || '—', { size: base, align: 'center' });
    s.rule();
    s.row('กระดาษ', width === '58mm' ? '58 มม.' : '80 มม.', { size: base });
    s.row('ความละเอียด', `${dpi} dpi · ${W} จุด`, { size: base });
    s.row('ต่อแบบ', conn || '—', { size: base });
    s.rule();
    s.wrap('ดูกรอบสี่เหลี่ยมรอบใบนี้', { size: base, bold: true });
    s.wrap('ถูก: เห็นเส้นกรอบครบทั้งซ้ายและขวา ห่างขอบกระดาษไม่เกิน 4 มม.', { size: base - 2, hang: 'ถูก: ' });
    s.wrap('ผิด: เส้นกรอบด้านขวาขาดหาย = ตั้งกว้างเกิน เลือกความละเอียด 180 dpi (หรือกระดาษ 58 มม.)',
           { size: base - 2, hang: 'ผิด: ' });
    s.wrap('ผิด: นอกกรอบเหลือที่ว่างเกิน 4 มม. = ตั้งแคบไป เลือก 203 dpi (หรือกระดาษ 80 มม.)',
           { size: base - 2, hang: 'ผิด: ' });
    s.rule();
    s.wrap('ภาษาไทยต้องอ่านออก สระและวรรณยุกต์ไม่หลุด: น้ำแข็ง ผู้ใหญ่ กิ่งก้าน ฤๅษี', { size: base - 2 });
    s.line('0123456789 ฿1,234.50', { size: base, bold: true });
    s.line(dateTime(Date.now()), { size: 16, align: 'center' });
    s.gap(6);

    const { canvas, height } = s.render();
    const c = canvas.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#000';
    c.fillRect(0, 0, W, 3); c.fillRect(0, height - 3, W, 3);
    c.fillRect(0, 0, 3, height); c.fillRect(W - 3, 0, 3, height);
    const perMm = dpi / 25.4;
    c.font = `14px "${fontFamily()}"`;
    for (let mm = 0; mm * perMm < W; mm++) {
        const x = Math.round(mm * perMm);
        const h = mm % 10 === 0 ? 22 : mm % 5 === 0 ? 15 : 8;
        c.fillRect(x, 3, 2, h);
        if (mm % 10 === 0 && mm && x + 26 < W) c.fillText(String(mm), x + 3, 24);
    }
    return { bitmap: toBits(canvas, W, height), width: W, height, canvas };
}

module.exports = { WIDTH, dpiOf, mmOf, createSheet, toBits, bitsToPng, kitchenSlip, receipt, visitSlip,
                   kioskTicket, testPage, fontFamily, loadLogo };
