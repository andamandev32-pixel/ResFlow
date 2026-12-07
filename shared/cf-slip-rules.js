/**
 * ResFlow — อ่านและตรวจสลิปโอนเงิน (§14 Validation Rule, §17)
 * ══════════════════════════════════════════════════════════════════
 * แยกเป็นสองขั้นที่ทดสอบแยกกันได้:
 *   parse(text, qrText)  ข้อความจาก OCR (+ mini-QR บนสลิป) → ยอด เวลา เลขอ้างอิง ธนาคาร
 *   check(parsed, ctx)   ผลที่อ่านได้ + ข้อมูล QR ที่เราออก → PASS / WARN / FAIL
 *
 * ★ อ่านไม่ออก = WARN ไม่ใช่ PASS
 *   OCR จากจอมือถือผ่านเว็บแคมพลาดได้เสมอ ค่าที่ไม่รู้ต้องไม่ถูกนับว่า "ผ่าน"
 *   ไม่งั้นภาพเบลอ ๆ ที่อ่านอะไรไม่ได้เลยจะกลายเป็นทางลัดให้ออเดอร์เข้าครัว
 *
 * ★ mini-QR บนสลิปเชื่อได้กว่าข้อความ — มันคือเลขอ้างอิงที่ธนาคารฝังไว้
 *   แต่ไม่มียอดเงิน ยอดจึงต้องมาจาก OCR เสมอ
 *
 * ⚠️ ตรรกะบริสุทธิ์ — ห้ามอ้าง window / require ไลบรารีภายนอก
 */
(function (root, factory) {
    const m = factory();
    if (typeof module === 'object' && module.exports) module.exports = m;
    else Object.keys(m).forEach((k) => { root[k] = m[k]; });
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    /** รหัสธนาคารใน mini-QR (มาตรฐานธนาคารแห่งประเทศไทย) */
    const BANK_CODES = {
        '002': 'BBL', '004': 'KBANK', '006': 'KTB', '011': 'TTB', '014': 'SCB',
        '022': 'CIMB', '024': 'UOB', '025': 'BAY', '030': 'GSB', '033': 'GHB',
        '034': 'BAAC', '067': 'TISCO', '069': 'KKP', '073': 'LHB',
    };

    /** ชื่อที่พบในข้อความสลิป — ลำดับสำคัญ คำเฉพาะมาก่อนคำกว้าง */
    const BANK_WORDS = [
        ['KBANK', /K\s*PLUS|กสิกร|KBank|KASIKORN/i],
        ['SCB',   /SCB|ไทยพาณิชย์/i],
        ['KTB',   /Krungthai|กรุงไทย|เป๋าตัง/i],
        ['BAY',   /Krungsri|กรุงศรี|KMA/i],
        ['TTB',   /ttb|ทหารไทย|ธนชาต/i],
        ['GSB',   /ออมสิน|MyMo|GSB/i],
        ['BBL',   /Bangkok\s*Bank|ธนาคารกรุงเทพ|Bualuang|บัวหลวง/i],
        ['KKP',   /เกียรตินาคิน|KKP/i],
        ['UOB',   /UOB|ยูโอบี/i],
        ['CIMB',  /CIMB|ซีไอเอ็มบี/i],
    ];

    const TH_MONTHS = [
        ['ม.ค.', 'มกราคม'], ['ก.พ.', 'กุมภาพันธ์'], ['มี.ค.', 'มีนาคม'], ['เม.ย.', 'เมษายน'],
        ['พ.ค.', 'พฤษภาคม'], ['มิ.ย.', 'มิถุนายน'], ['ก.ค.', 'กรกฎาคม'], ['ส.ค.', 'สิงหาคม'],
        ['ก.ย.', 'กันยายน'], ['ต.ค.', 'ตุลาคม'], ['พ.ย.', 'พฤศจิกายน'], ['ธ.ค.', 'ธันวาคม'],
    ];
    const EN_MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun',
                       'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

    /**
     * "ก.ย." → pattern ที่ยอมให้ OCR ทำจุดหาย หรืออ่านจุดเป็นสระล่าง/บน ("กุย.")
     * จุดแต่ละจุดจึงแทนด้วย "อะไรก็ได้ไม่เกิน 2 ตัวในกลุ่มจุด/ช่องว่าง/สระลอย"
     */
    const SEP = '[.,\\s\\u0E31\\u0E34-\\u0E3A\\u0E47-\\u0E4E]{0,2}';
    function looseAbbr(a) {
        return a.split('.').filter(Boolean)
            .map((part) => part.split('').join('\\s?')).join(SEP) + SEP;
    }
    // ชื่อย่อยาวก่อน — "ม.ค." แบบหลวม ๆ จะไปจับ "มี.ค." ได้ถ้าตรวจก่อน
    const MONTH_RE = TH_MONTHS.map(([abbr, full], i) => ({
        i, len: abbr.length, re: new RegExp('(?:' + full + '|' + looseAbbr(abbr) + ')'),
    })).sort((a, b) => b.len - a.len);

    /** แก้ความผิดพลาดที่ OCR ชอบทำกับตัวเลข: O/o/l/I ติดกับตัวเลข */
    function fixDigits(s) {
        return s
            .replace(/(?<=\d)[Oo](?=[\d.,])|(?<=[\d.,])[Oo](?=\d|\b)/g, '0')
            .replace(/(?<=\d)[lI|](?=\d)/g, '1');
    }

    function toNum(s) {
        const n = parseFloat(String(s).replace(/[,\s]/g, ''));
        return isFinite(n) ? n : null;
    }

    const MONEY = /(\d{1,3}(?:[,\s]\d{3})*|\d+)[.,](\d{2})(?!\d)/g;

    /**
     * ยอดเงิน — หาจากบรรทัดที่มีคำว่า "จำนวน/Amount" ก่อน (ตัวเลขอาจอยู่บรรทัดถัดไป)
     * ข้ามบรรทัดค่าธรรมเนียม/ยอดคงเหลือ ซึ่งเป็นตัวเลขรูปแบบเดียวกันบนสลิปเดียวกัน
     */
    function findAmount(lines) {
        const SKIP = /ค่าธรรมเนียม|fee|คงเหลือ|balance|ยอดเงินคงเหลือ/i;
        const KEY = /จำนวน|ยอดเงิน|ยอดโอน|amount|total/i;
        const moneyIn = (line) => {
            const out = [];
            let m;
            MONEY.lastIndex = 0;
            while ((m = MONEY.exec(line))) out.push(toNum(m[1] + '.' + m[2]));
            return out.filter((n) => n != null);
        };

        for (let i = 0; i < lines.length; i++) {
            if (!KEY.test(lines[i]) || SKIP.test(lines[i])) continue;
            for (let j = i; j < Math.min(lines.length, i + 3); j++) {
                if (j > i && SKIP.test(lines[j])) break;
                const got = moneyIn(lines[j]);
                if (got.length) return got[0];
            }
        }

        // ไม่เจอคำนำ — รับเฉพาะกรณีมีตัวเลขเงินที่ไม่ใช่ศูนย์เพียงค่าเดียว
        // (มีหลายค่าแล้วเดาเอาจะเลือกผิดได้ ปล่อยเป็น "อ่านไม่ได้" ให้คนตรวจดีกว่า)
        const all = new Set();
        lines.forEach((l) => { if (!SKIP.test(l)) moneyIn(l).forEach((n) => { if (n > 0) all.add(n); }); });
        return all.size === 1 ? [...all][0] : null;
    }

    /** ปี 2 หลัก/4 หลัก พ.ศ./ค.ศ. → ค.ศ. เลือกค่าที่ใกล้ "ตอนนี้" ที่สุด */
    function fullYear(y, now) {
        y = parseInt(y, 10);
        if (y >= 2400) return y - 543;
        if (y >= 1900) return y;
        const cur = now.getUTCFullYear();
        const be = 2500 + y - 543, ce = 2000 + y;
        return Math.abs(be - cur) <= Math.abs(ce - cur) ? be : ce;
    }

    /** วันเวลาบนสลิปเป็นเวลาไทยเสมอ (UTC+7) ไม่ขึ้นกับโซนเวลาของเครื่องที่รัน */
    function bangkok(y, mo, d, hh, mm, ss) {
        if (!(mo >= 0 && mo < 12 && d >= 1 && d <= 31 && hh < 24 && mm < 60)) return null;
        return new Date(Date.UTC(y, mo, d, hh - 7, mm, ss || 0));
    }

    function findDateTime(text, now) {
        const time = /(\d{1,2})\s*[:.]\s*(\d{2})(?:\s*[:.]\s*(\d{2}))?(?!\d)/;
        const flat = text.replace(/\s+/g, ' ');

        // ไทย: 24 ก.ย. 69 14:32 · 24 กันยายน 2569 - 14:32 น.
        for (const { i, re } of MONTH_RE) {
            const m = new RegExp('(\\d{1,2})\\s*' + re.source + '\\s*(\\d{2,4})').exec(flat);
            if (!m) continue;
            const t = time.exec(flat.slice(m.index + m[0].length));
            if (!t) continue;
            return bangkok(fullYear(m[2], now), i, +m[1], +t[1], +t[2], t[3] ? +t[3] : 0);
        }

        // อังกฤษ: 24 Sep 2026 14:32 · 24 Sep 26, 14:32
        const e = /(\d{1,2})\s*([A-Za-z]{3})[a-z]*\.?,?\s*(\d{2,4})/.exec(flat);
        if (e && EN_MONTHS.includes(e[2].toLowerCase())) {
            const t = time.exec(flat.slice(e.index + e[0].length));
            if (t) {
                return bangkok(fullYear(e[3], now), EN_MONTHS.indexOf(e[2].toLowerCase()),
                    +e[1], +t[1], +t[2], t[3] ? +t[3] : 0);
            }
        }

        // ตัวเลขล้วน: 24/09/2569 14:32
        const n = /(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})/.exec(flat);
        if (n) {
            const t = time.exec(flat.slice(n.index + n[0].length));
            if (t) return bangkok(fullYear(n[3], now), +n[2] - 1, +n[1], +t[1], +t[2], t[3] ? +t[3] : 0);
        }
        return null;
    }

    /**
     * วันเวลาจากเลขอ้างอิงใน mini-QR ของ K PLUS (ยกมาจาก cafeflow) — ใช้เมื่ออ่านจากภาพไม่ออก
     * โครง: 016 + ลำดับวันในปี 3 หลัก + HHMM   เช่น 016 341 1022… = 7 ธ.ค. 10:22
     * ธนาคารอื่นเลขเป็นแบบสุ่ม ใช้ไม่ได้ จึงรับเฉพาะรหัสธนาคาร 004
     */
    function refDateTime(fromQr, now) {
        if (!fromQr || fromQr.bankCode !== '004') return null;
        const m = /^016(\d{3})(\d{2})(\d{2})/.exec(fromQr.ref);
        if (!m) return null;
        const doy = +m[1], hh = +m[2], mm = +m[3];
        if (doy < 1 || doy > 366 || hh > 23 || mm > 59) return null;
        const today = new Date(now.getTime() + 7 * 3600000);
        // วันในเลขอยู่หลังวันนี้ = สลิปของปีก่อน (ไม่ใช่อนาคต)
        let y = today.getUTCFullYear();
        if (Date.UTC(y, 0, doy, hh - 7, mm) > now.getTime() + 24 * 3600000) y -= 1;
        return new Date(Date.UTC(y, 0, doy, hh - 7, mm));
    }

    /** OCR ตัดยอดเป็นสองกล่อง "80" | ".00 บาท" — ต่อกลับก่อนหา (ยกมาจาก cafeflow) */
    function joinSplitAmounts(lines) {
        const out = [];
        for (let i = 0; i < lines.length; i++) {
            const a = lines[i], b = lines[i + 1] || '';
            if (/^\s*(?:\d{1,3}(?:,\d{3})*|\d{1,7})\s*$/.test(a) && /^\s*[.,]\d{2}(?!\d)/.test(b)) {
                out.push(a.trim() + b.trim().replace(/^,/, '.'));
                i++;
            } else out.push(a);
        }
        return out;
    }

    function findRef(lines) {
        // "ที่รายการ" ไม่เอาคำว่าเลข — OCR อ่าน "เลขที่" เป็น "เลยที่" บ่อย
        const KEY = /(?:เล.)?ที่รายการ|รหัสอ้างอิง|เลขอ้างอิง|หมายเลขอ้างอิง|เลขที่อ้างอิง|transaction\s*(?:id|no)|ref(?:erence)?\s*(?:no|id)?/i;
        const TOKEN = /[A-Za-z0-9]{10,}/;
        for (let i = 0; i < lines.length; i++) {
            if (!KEY.test(lines[i])) continue;
            for (let j = i; j < Math.min(lines.length, i + 3); j++) {
                const rest = j === i ? lines[j].replace(KEY, ' ') : lines[j];
                const m = TOKEN.exec(rest.replace(/[\s:]/g, ''));
                if (m && /\d{6,}/.test(m[0])) return m[0].toUpperCase();
            }
        }
        return null;
    }

    function findBank(text) {
        for (const [code, re] of BANK_WORDS) if (re.test(text)) return code;
        return null;
    }

    /** TLV แบบ EMV (tag 2 หลัก · ความยาว 2 หลัก) — คืน null ถ้าโครงพัง */
    function tlv(s) {
        const out = {};
        let i = 0;
        while (i < s.length) {
            if (i + 4 > s.length) return null;
            const tag = s.substr(i, 2), len = parseInt(s.substr(i + 2, 2), 10);
            if (!/^\d{2}$/.test(tag) || isNaN(len) || i + 4 + len > s.length) return null;
            out[tag] = s.substr(i + 4, len);
            i += 4 + len;
        }
        return out;
    }

    /**
     * mini-QR บนสลิป (Slip Verify API ของธนาคารไทย)
     * โครง: 00 → { 00: API ID "000001", 01: รหัสธนาคารผู้โอน, 02: เลขอ้างอิง } · 51: "TH" · 91: CRC
     * คืน null ถ้าไม่ใช่ QR ของสลิป — เช่นลูกค้ายก QR พร้อมเพย์ของร้านขึ้นมาแทน
     */
    function parseSlipQr(qr) {
        if (!qr || typeof qr !== 'string') return null;
        const top = tlv(qr.trim());
        if (!top || !top['00'] || top['51'] !== 'TH') return null;
        const inner = tlv(top['00']);
        if (!inner || !inner['02'] || !/^0000\d\d$/.test(inner['00'] || '')) return null;
        return { ref: inner['02'].toUpperCase(), bank: BANK_CODES[inner['01']] || null,
                 bankCode: inner['01'] || null };
    }

    /**
     * @param {string} text   ข้อความจาก OCR
     * @param {string} [qr]   ข้อความจาก mini-QR ถ้าถอดได้
     * @param {Date}   [now]  ใช้เดาปี 2 หลักว่าเป็น พ.ศ. หรือ ค.ศ.
     */
    function parse(text, qr, now) {
        now = now || new Date();
        const clean = fixDigits(String(text || '')).replace(/\r/g, '');
        const lines = stripBanner(clean.normalize('NFC').replace(/ํา/g, 'ำ')
            .split('\n').map((l) => l.trim()).filter(Boolean));
        const fromQr = parseSlipQr(qr);

        const txAt = findDateTime(clean, now) || refDateTime(fromQr, now);
        const textRef = findRef(lines);
        return {
            amount: findAmount(joinSplitAmounts(lines)),
            txAt: txAt ? txAt.toISOString() : null,
            ref: fromQr ? fromQr.ref : textRef,
            bank: (fromQr && fromQr.bank) || findBank(clean),
            source: fromQr ? 'BARCODE' : 'TEXT',
            receiver: findParties(lines).receiver,
        };
    }

    /* ══════════════════════════════════════════════════════════════
       คนโอน / ผู้รับ (ยกมาจาก cafeflow)
       ══════════════════════════════════════════════════════════════
       สลิปไทยมีสองแบบ: ชื่อ → เลขบัญชีปิดบางหลัก (คู่แรก = คนโอน · คู่ที่สอง = ผู้รับ)
       หรือมีคำว่า "จาก" / "ไปยัง" กำกับ · เลขบัญชีเชื่อได้กว่าชื่อ */

    const BANK_NAMES = [
        ['กสิกรไทย', 'กสิกร', 'kbank', 'k plus', 'make'], ['กรุงไทย', 'krungthai', 'ktb'],
        ['ไทยพาณิชย์', 'scb'], ['กรุงเทพ', 'bangkok bank', 'bbl'], ['กรุงศรี', 'krungsri'],
        ['ทีทีบี', 'ttb'], ['ออมสิน', 'gsb', 'mymo'], ['ธ.ก.ส.', 'baac'], ['ซีไอเอ็มบี', 'cimb'],
        ['ยูโอบี', 'uob'], ['เกียรตินาคินภัทร', 'kkp'], ['แลนด์ แอนด์ เฮ้าส์', 'lh bank'],
        ['พร้อมเพย์', 'promptpay', 'prompt'], ['ทรูมันนี่', 'truemoney'],
    ];
    // วรรณยุกต์/สระบนล่างหายหรือผิดบ่อยใน OCR — ตัดทิ้งก่อนเทียบคำ
    const bare = (s) => String(s || '').toLowerCase().replace(/[\u0e31\u0e34-\u0e3a\u0e47-\u0e4e.\s]/g, '');
    const BANK_BARE = BANK_NAMES.map((names) => ({ name: names[0], keys: names.map(bare).filter((k) => k.length >= 3) }));

    function bankOf(line) {
        const b = bare(line).replace(/^ธ/, '');
        if (b.length < 3) return null;
        const hit = BANK_BARE.find((x) => x.keys.some((k) => b === k || (b.includes(k) && b.length <= k.length + 4)));
        return hit ? hit.name : null;
    }

    /** เลขบัญชี/พร้อมเพย์ที่ปิดบางหลัก เช่น xxx-x-x8204-x · XXX-X-X2811-x · ****** 5706 */
    const MASKED = /[xX×*]{2,}|(?:[xX×*][-\s]?){3,}/;
    function tailOf(line) {
        if (!MASKED.test(line)) return null;
        const d = String(line).replace(/\D/g, '');
        return d.length >= 3 && d.length <= 6 ? d : null;
    }

    const NAME_PREFIX = /^(นาย|นางสาว|นาง|น\.ส\.?|ด\.ช\.|ด\.ญ\.|บจก\.?|บริษัท|หจก\.?|ร้าน)/;
    const NOT_NAME = /สำเร็จ|รายการ|จำนวน|ค่าธรรม|บันทึก|สแกน|อ้างอิง|พร้อมเพย์|biller|รหัส|เลขที่|by kbank|ตรวจสอบ|แชร์|บาท|จาก|ไปยัง|ผู้รับเงิน/i;

    /** บรรทัดนี้หน้าตาเป็นชื่อคน/ร้านไหม — มีอักษรไทย ≥3 ตัว ไม่ใช่ป้ายหรือชื่อธนาคาร */
    function nameish(line) {
        const s = String(line || '').trim();
        if (!s || NOT_NAME.test(s) || bankOf(s) || tailOf(s)) return false;
        if (/\d{3,}/.test(s)) return false;
        return (s.match(/[\u0e01-\u0e2e]/g) || []).length >= 3;
    }
    const cleanName = (s) => String(s || '').replace(/\s*[*•]+\s*$/, '').replace(/\s+/g, ' ').trim();

    /** หาชื่อที่ใกล้เลขบัญชีที่สุด — ให้ชื่อที่มีคำนำหน้า (นาย/น.ส./ร้าน) ก่อน · ห้ามข้ามเส้นแบ่ง */
    function nameNear(txt, i, lo, hi) {
        let best = null;
        for (let k = i - 1; k >= Math.max(lo, i - 5); k--) {
            if (!nameish(txt[k])) continue;
            if (NAME_PREFIX.test(txt[k].trim())) return cleanName(txt[k]);
            if (!best) best = cleanName(txt[k]);
        }
        if (best) return best;
        for (let k = i + 1; k <= Math.min(hi, i + 2); k++) if (nameish(txt[k])) return cleanName(txt[k]);
        return null;
    }

    function bankNear(txt, lo, hi) {
        for (let k = lo; k <= hi; k++) { const b = bankOf(txt[k]); if (b) return b; }
        return null;
    }

    function findParties(txt) {
        const n = txt.length;
        const iFrom = txt.findIndex((l) => /^จาก\b|^จาก$|^from$/i.test(String(l).trim()));
        const iTo = txt.findIndex((l) => /^ไปยัง|^ไป$|^to$/i.test(String(l).trim()));
        const party = (lo, hi) => {
            let tail = null, tailAt = -1;
            for (let k = lo; k <= hi; k++) { const t = tailOf(txt[k]); if (t) { tail = t; tailAt = k; break; } }
            let name = null;
            if (tailAt >= 0) name = nameNear(txt, tailAt, lo, hi);
            if (!name) for (let k = lo; k <= hi; k++) if (nameish(txt[k])) { name = cleanName(txt[k]); break; }
            if (!name && !tail) return null;
            return { name, tail, bank: bankNear(txt, lo, hi) };
        };

        // แบบ ข. — มีป้าย จาก / ไปยัง
        if (iFrom >= 0 && iTo > iFrom) {
            return { sender: party(iFrom + 1, iTo - 1), receiver: party(iTo + 1, Math.min(n - 1, iTo + 5)) };
        }

        // แบบ ก. — จับคู่ชื่อกับเลขบัญชีตามลำดับ
        const tails = [];
        txt.forEach((l, i) => { if (tailOf(l)) tails.push(i); });
        const at = (ti, prev, next) => {
            const lo = prev == null ? Math.max(0, ti - 5) : prev + 1;
            const hi = next == null ? Math.min(n - 1, ti + 2) : next - 1;
            return { name: nameNear(txt, ti, lo, hi), tail: tailOf(txt[ti]), bank: bankNear(txt, lo, ti + 1) };
        };
        if (tails.length >= 2) {
            return { sender: at(tails[0], null, tails[1]), receiver: at(tails[1], tails[0], null) };
        }
        if (tails.length === 1) {
            // เจอคู่เดียว (อีกฝั่งหลุดกรอบ) — ถ้าอยู่หลังป้าย "จาก" คือคนโอน ไม่งั้นถือว่าเป็นผู้รับ
            const p = at(tails[0], null, null);
            return iFrom >= 0 && iFrom < tails[0] ? { sender: p, receiver: null } : { sender: null, receiver: p };
        }
        return { sender: null, receiver: null };
    }

    /** เทียบชื่อแบบยอมให้ OCR เพี้ยน — ตัดคำนำหน้า วรรณยุกต์ แล้วดูว่าขึ้นต้นตรงกันหรือต่างกันน้อย */
    function nameMatch(a, b) {
        const norm = (s) => bare(String(s || '').replace(NAME_PREFIX, ''));
        const x = norm(a), y = norm(b);
        if (x.length < 3 || y.length < 3) return false;
        if (x.includes(y) || y.includes(x)) return true;
        if (x.length >= 4 && y.startsWith(x.slice(0, Math.max(4, x.length - 1)))) return true;   // ชื่อถูกปิดท้าย "รัชฎา น"
        if (y.length >= 4 && x.startsWith(y.slice(0, Math.max(4, y.length - 1)))) return true;
        // ระยะแก้ไข ≤ 20% ของความยาว
        const d = Array.from({ length: x.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= y.length; j++) d[0][j] = j;
        for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++) {
            d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
        }
        return d[x.length][y.length] <= Math.max(1, Math.floor(Math.max(x.length, y.length) * 0.2));
    }

    /**
     * ผู้รับเงินคือร้านเราไหม
     *   shop = { name, accounts: ['0801865706', '1234582045'] }  (ไม่ได้ตั้งไว้ → SKIP)
     * เลขท้ายบัญชีตรง = ผ่าน · เลขมีแต่ไม่ตรงทุกบัญชี = ไม่ผ่าน (ตัวเลขเชื่อได้)
     * ไม่มีเลข → ใช้ชื่อ: ตรง = ผ่าน · อ่านชื่อได้แต่ไม่ตรง = ไม่ผ่าน · ไม่เห็นผู้รับ = ไม่รู้
     */
    function receiverCheck(receiver, shop) {
        const accounts = ((shop && shop.accounts) || []).map((a) => String(a).replace(/\D/g, '')).filter((a) => a.length >= 4);
        const shopName = shop && shop.name ? String(shop.name).trim() : '';
        if (!accounts.length && !shopName) return 'SKIP';
        if (!receiver || (!receiver.name && !receiver.tail)) return 'UNKNOWN';
        if (receiver.tail && accounts.length) {
            if (accounts.some((a) => a.includes(receiver.tail))) return 'PASS';
            if (shopName && receiver.name) return nameMatch(receiver.name, shopName) ? 'PASS' : 'FAIL';
            // เลขท้ายไม่ตรงและไม่มีชื่อให้เทียบ — ตัดสินว่าไม่ใช่ร้านได้เฉพาะเมื่อร้านกรอกเลขบัญชีจริงไว้
            // (พร้อมเพย์/e-wallet จาก QR ไม่โผล่บนสลิป สลิปกสิกรโชว์แต่เลขบัญชีจริง xxx-x-x3118-x · 21/10/2569)
            const bank = shop.bankAccounts ? shop.bankAccounts.map((a) => String(a).replace(/\D/g, '')).filter((a) => a.length >= 4) : accounts;
            return bank.length ? 'FAIL' : 'UNKNOWN';
        }
        if (receiver.name && shopName) return nameMatch(receiver.name, shopName) ? 'PASS' : 'FAIL';
        return 'UNKNOWN';
    }

    /**
     * ตัดแถบแจ้งเตือนของมือถือที่เด้งทับหัวสลิป — "รับเงินสำเร็จ · ได้รับ +1.00 บาท เข้าพร้อมเพย์ จากบัญชี… · ตอนนี้ · XXX-X-XX118-1"
     * (เจอจริง 09/10/2569: แอปอีกธนาคารเด้งตอนลูกค้ายื่นสลิป → เลขบัญชีในแถบถูกนับเป็น "คนโอน"
     *  คนโอนจริงเลื่อนไปเป็น "ผู้รับ" แล้วตัดสินว่าไม่ใช่บัญชีร้าน · และถ้าอ่านคำว่า "จำนวน" ไม่ออก
     *  ยอดในแถบ (อาจเป็นเงินก้อนอื่นที่เข้าพอดี) จะถูกหยิบเป็นยอดสลิป)
     * เริ่มตัดเฉพาะเมื่อเจอหัวแจ้งเตือนชัด ๆ (ได้รับ +… / รับเงินสำเร็จ — สลิปโอนจริงไม่มีคำพวกนี้)
     * แล้วตัดบรรทัดต่อจากนั้นไม่เกิน 3 บรรทัดที่เป็นเนื้อแถบ (เข้าพร้อมเพย์ / จากบัญชี / ตอนนี้) จนถึงเลขบัญชีปิดหลักในแถบ
     * คำว่า "จากบัญชี" ลำพังไม่ตัด — สลิปบางธนาคารใช้คำนี้ในเนื้อสลิปเอง
     */
    const BANNER_HEAD = /ได้รับ\s*\+|^\s*\+\s*[\d,]+\.\d{2}|รับเงินสำเร็จ/;
    const BANNER_BODY = /ได้รับ\s*\+|เข้าพร้อมเพย์|จากบัญ[ชซ]ี|^\s*(?:ตอนนี้|now|เมื่อสักครู่)\s*$/i;
    function stripBanner(txt) {
        const out = [];
        let until = -1;
        txt.forEach((ln, i) => {
            if (BANNER_HEAD.test(ln)) { until = i + 3; return; }
            if (i <= until) {
                if (MASKED.test(ln)) { until = -1; return; }      // เลขบัญชีในแถบ = ปลายแถบ
                if (BANNER_BODY.test(ln)) { until = Math.max(until, i + 2); return; }
            }
            out.push(ln);
        });
        return out;
    }

    const MIN = 60 * 1000;

    /**
     * กฎ 4 ข้อ (§14) + ผู้รับเงิน — ทุกข้อคืน { key, ok, level, msg } ให้หน้าแคชเชียร์แสดงได้ตรง ๆ
     *
     * @param ctx.amount       ยอดที่ต้องชำระ
     * @param ctx.qrCreatedAt  เวลาออก QR
     * @param ctx.qrExpiresAt  เวลาหมดอายุ QR
     * @param ctx.refSeen      เลขอ้างอิงนี้เคยใช้กับออเดอร์อื่นแล้วหรือไม่
     * @param ctx.graceSec     ผ่อนเวลาหลังหมดอายุ (คนโอนทันแต่ยกสลิปช้า)
     * @param ctx.shop         บัญชีร้าน { name, accounts, bankAccounts } — ส่งมาจึงตรวจผู้รับ
     * @param ctx.now
     */
    function check(p, ctx) {
        const now = ctx.now ? new Date(ctx.now) : new Date();
        const grace = (ctx.graceSec != null ? ctx.graceSec : 180) * 1000;
        const checks = [];
        const add = (key, level, msg) => checks.push({ key, ok: level === 'PASS', level, msg });

        if (p.amount == null) add('amount', 'WARN', 'อ่านยอดเงินไม่ได้');
        else if (Math.abs(p.amount - Number(ctx.amount)) > 0.005) {
            add('amount', 'FAIL', `ยอดในสลิป ฿${p.amount.toFixed(2)} ไม่ตรงกับยอด ฿${Number(ctx.amount).toFixed(2)}`);
        } else add('amount', 'PASS', `ยอดตรง ฿${p.amount.toFixed(2)}`);

        if (!p.txAt) add('time', 'WARN', 'อ่านวันเวลาที่โอนไม่ได้');
        else {
            const t = new Date(p.txAt).getTime();
            // สลิปส่วนใหญ่แสดงแค่ระดับนาที — ปัดเวลาออก QR ลงเป็นนาทีก่อน + เผื่อนาฬิกาคลาด 1 นาที
            const created = Math.floor(new Date(ctx.qrCreatedAt).getTime() / MIN) * MIN - MIN;
            const expires = new Date(ctx.qrExpiresAt).getTime();
            if (t < created) add('time', 'FAIL', 'สลิปนี้โอนก่อนออก QR — อาจเป็นสลิปเก่า');
            else if (t > now.getTime() + 5 * MIN) add('time', 'FAIL', 'เวลาในสลิปอยู่ในอนาคต');
            else if (t > expires + grace) add('time', 'WARN', 'โอนหลัง QR หมดเวลา');
            else add('time', 'PASS', 'เวลาโอนอยู่ในช่วงของ QR');
        }

        if (!p.ref) add('ref', 'WARN', 'อ่านเลขอ้างอิงไม่ได้');
        else if (ctx.refSeen) add('ref', 'FAIL', 'สลิปนี้เคยใช้ชำระไปแล้ว');
        else add('ref', 'PASS', 'เลขอ้างอิงไม่ซ้ำ');

        // ผ่านได้ทางเดียวคือยืนยันได้ว่าเข้าบัญชีร้าน — ร้านไม่ได้ใส่บัญชีไว้ก็ให้คนตรวจ
        let receiverState = null;
        if (ctx.shop) {
            receiverState = receiverCheck(p.receiver, ctx.shop);
            const rv = p.receiver || {};
            const who = [rv.name, rv.tail ? 'บัญชีลงท้าย ' + rv.tail : null].filter(Boolean).join(' · ');
            if (receiverState === 'PASS') add('receiver', 'PASS', `โอนเข้าบัญชีร้าน (${who})`);
            else if (receiverState === 'FAIL') add('receiver', 'FAIL', `ผู้รับเงินคือ ${who} — ไม่ใช่บัญชีร้าน`);
            else if (receiverState === 'SKIP') add('receiver', 'WARN', 'ร้านยังไม่ได้ใส่บัญชีรับเงิน — ตรวจผู้รับจากภาพ');
            else add('receiver', 'WARN', who ? `ยืนยันผู้รับไม่ได้ (${who}) — ตรวจจากภาพ` : 'ไม่เห็นชื่อผู้รับเงิน');
        }

        const verdict = checks.some((c) => c.level === 'FAIL') ? 'FAIL'
            : checks.some((c) => c.level === 'WARN') ? 'WARN' : 'PASS';

        // อ่านยอด เวลา หรือผู้รับไม่ได้ = ภาพใช้ตัดสินไม่ได้ ให้ลูกค้าถ่ายใหม่ก่อน (แบบ cafeflow)
        // ลูกค้าไม่ติดวน: ครบ 3 ครั้งหรือกด "แจ้งพนักงาน" ก็ไปให้แคชเชียร์ตรวจ
        const unreadable = p.amount == null || !p.txAt || (receiverState === 'UNKNOWN' && !p.receiver);
        return { verdict, checks, unreadable };
    }

    return { CFSlipRules: { parse, check, parseSlipQr, findParties, receiverCheck, nameMatch, stripBanner, BANK_CODES } };
});
