/**
 * ResFlow — ตัวเล่นเสียงบอกขั้นตอน (P5)
 * ══════════════════════════════════════════════════════════════════
 * ลำดับการเล่นต่อหนึ่งเสียง
 *   1) ไฟล์ที่ร้านอัดไว้  app/audio/<th|en>/<id>.mp3
 *   2) ไม่มีไฟล์ → เสียงสังเคราะห์ของเครื่อง (speechSynthesis) ภาษาเดียวกัน — ถ้าเปิดไว้และเครื่องมีเสียงภาษานั้น
 *   3) ไม่มีทั้งสองอย่าง → เสียงกริ่ง เฉพาะเสียงที่ต้องเรียกความสนใจ (chime: true) อย่างอื่นเงียบ
 *
 * รู้ว่ามีไฟล์ไหนบ้างจาก setAvailable() (หน้าเว็บถาม /api/voice/files) — ไม่ลองโหลดไฟล์ที่ไม่มี
 * ยังไม่รู้ (อาร์ติแฟกต์/เดโม) → ลองไฟล์ก่อน พลาดแล้วจำไว้ ไม่ลองซ้ำ
 *
 * กันเสียงซ้อน: interrupt=true เสียงใหม่ตัดเสียงเก่า · false ต่อคิวหลังเสียงที่เล่นอยู่
 *
 * ⚠️ ไม่มี fetch/localStorage — ฝังในอาร์ติแฟกต์ได้
 * ⚠️ เบราว์เซอร์ไม่ให้เล่นเสียงจนกว่าจะมีคนแตะจอครั้งแรก — คีออสก์ได้จากการแตะเริ่มสั่ง
 *    จอเรียกคิวต้องกด "เปิดเสียง" ครั้งเดียว (หรือเปิด Chrome ด้วย --autoplay-policy=no-user-gesture-required)
 */
(function () {
    'use strict';

    const BASE = 'audio/';
    let available = null;            // null = ไม่รู้ · Map<'th/welcome', version>
    const missing = new Set();       // ไฟล์ที่ลองแล้วไม่มี
    let current = null;              // { audio | utter, done }
    let queue = Promise.resolve();
    let token = 0;
    let audioCtx = null;

    const LANG_TAG = { th: 'th', en: 'en' };

    function cueText(id, lang) {
        const c = window.RFVoiceCues && RFVoiceCues.get(id);
        return c ? (c[lang] || c.th) : '';
    }

    function hasFile(key) {
        if (missing.has(key)) return false;
        return available === null ? true : available.has(key);
    }

    function fileUrl(key) {
        const v = available && available.get(key);
        return BASE + key + '.mp3' + (v ? '?v=' + v : '');
    }

    function ttsVoice(lang) {
        if (!('speechSynthesis' in window)) return null;
        const tag = LANG_TAG[lang] || lang;
        const voices = speechSynthesis.getVoices() || [];
        return voices.find((v) => v.lang && v.lang.toLowerCase().startsWith(tag)) || null;
    }

    /** กริ่งสองโน้ตแบบเดียวกับจอเรียกคิวเดิม — ไม่ต้องใช้ไฟล์ */
    function chime(volume) {
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state !== 'running') audioCtx.resume();
            const now = audioCtx.currentTime;
            [880, 660].forEach((freq, i) => {
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = 'sine';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.0001, now + i * 0.18);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, 0.25 * volume), now + i * 0.18 + 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, now + i * 0.18 + 0.45);
                osc.connect(gain).connect(audioCtx.destination);
                osc.start(now + i * 0.18);
                osc.stop(now + i * 0.18 + 0.5);
            });
        } catch (e) { /* ไม่มี WebAudio — เงียบ */ }
        return new Promise((ok) => setTimeout(ok, 700));
    }

    /** บี๊บสองครั้ง — 'ok' สูงใส ติ๊ง-ติ๊ง (สลิปผ่าน) · 'bad' ต่ำ ปู๊ด-ปู๊ด (สลิปไม่ผ่าน) */
    function beep(kind, volume) {
        const ok = kind !== 'bad';
        const freq = ok ? 1568 : 220, len = ok ? 0.14 : 0.24, gap = ok ? 0.2 : 0.34, peak = (ok ? 0.22 : 0.16) * volume;
        try {
            audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
            if (audioCtx.state !== 'running') audioCtx.resume();
            const now = audioCtx.currentTime;
            [0, 1].forEach((i) => {
                const t0 = now + i * gap;
                const osc = audioCtx.createOscillator();
                const gain = audioCtx.createGain();
                osc.type = ok ? 'sine' : 'square';
                osc.frequency.value = freq;
                gain.gain.setValueAtTime(0.0001, t0);
                gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), t0 + 0.01);
                gain.gain.setValueAtTime(Math.max(0.001, peak), t0 + len - 0.03);
                gain.gain.exponentialRampToValueAtTime(0.0001, t0 + len);
                osc.connect(gain).connect(audioCtx.destination);
                osc.start(t0);
                osc.stop(t0 + len + 0.02);
            });
        } catch (e) { /* ไม่มี WebAudio — เงียบ */ }
        return new Promise((done) => setTimeout(done, (gap + len) * 1000 + 80));
    }

    function playFile(key, volume, my) {
        return new Promise((ok, fail) => {
            const a = new Audio(fileUrl(key));
            a.volume = Math.max(0, Math.min(1, volume));
            current = { audio: a };
            a.onended = () => ok();
            a.onerror = () => { missing.add(key); fail(new Error('no file')); };
            const p = a.play();
            if (p && p.catch) p.catch((err) => {
                // NotAllowedError = ยังไม่มีคนแตะจอ ไม่ใช่ไฟล์หาย — ไม่จำว่าหาย
                if (err && err.name !== 'NotAllowedError') missing.add(key);
                fail(err);
            });
            if (my !== token) { a.pause(); ok(); }
        });
    }

    function speak(text, lang, volume) {
        const voice = ttsVoice(lang);
        if (!voice || !text) return null;
        return new Promise((ok) => {
            const u = new SpeechSynthesisUtterance(text);
            u.voice = voice;
            u.lang = voice.lang;
            u.volume = Math.max(0, Math.min(1, volume));
            u.rate = lang === 'th' ? 0.95 : 1;
            u.onend = () => ok();
            u.onerror = () => ok();
            current = { utter: u };
            speechSynthesis.speak(u);
        });
    }

    /** เล่นหนึ่งเสียงตามลำดับไฟล์ → เสียงสังเคราะห์ → กริ่ง */
    async function playOne(id, o, my) {
        const key = o.lang + '/' + id;
        if (hasFile(key)) {
            try { await playFile(key, o.volume, my); return; } catch (e) { /* ตกไปทางสำรอง */ }
        }
        if (my !== token) return;
        const c = window.RFVoiceCues && RFVoiceCues.get(id);
        // เสียงบี๊บไม่ใช่คำพูด — ห้ามให้เสียงสังเคราะห์อ่านคำอธิบาย
        if (c && c.tone) { await beep(c.tone, o.volume); return; }
        if (o.tts) {
            const p = speak(cueText(id, o.lang), o.lang, o.volume);
            if (p) { await p; return; }
        }
        if (c && c.chime) await chime(o.volume);
    }

    function norm(o) {
        o = o || {};
        return {
            lang: o.lang === 'en' ? 'en' : 'th',
            volume: o.volume == null ? 0.8 : Number(o.volume),
            tts: o.tts !== false,
            interrupt: o.interrupt !== false,
        };
    }

    const RFVoice = {
        /** รายการไฟล์ที่มีจริง [{ path: 'th/welcome.mp3', v: 1712… }] จาก /api/voice/files */
        setAvailable(files) {
            available = new Map();
            (files || []).forEach((f) => {
                const key = String(f.path || f).replace(/\.mp3$/i, '');
                available.set(key, f.v || '');
            });
            missing.clear();
        },
        has(id, lang) { return hasFile((lang === 'en' ? 'en' : 'th') + '/' + id); },

        stop() {
            token++;
            if (current && current.audio) { try { current.audio.pause(); } catch (e) { /* */ } }
            if ('speechSynthesis' in window) { try { speechSynthesis.cancel(); } catch (e) { /* */ } }
            current = null;
        },

        /** เล่นหนึ่งเสียง · opts: { lang, volume 0–1, tts, interrupt } */
        play(id, opts) { return this.playSeq([id], opts); },

        /**
         * เล่นหลายเสียงต่อกันเป็นประโยค (เรียกคิว)
         * ไฟล์ส่วนใดส่วนหนึ่งไม่มี → ให้เสียงสังเคราะห์อ่าน fallbackText ทั้งประโยคแทน (ไม่ต่อครึ่งไฟล์ครึ่งสังเคราะห์)
         */
        playSeq(ids, opts, fallbackText) {
            const o = norm(opts);
            if (o.interrupt) { this.stop(); queue = Promise.resolve(); }
            const my = token;
            const run = async () => {
                if (my !== token) return;
                // null ในลำดับ = ส่วนที่ไม่มีเสียงอัดแน่นอน (เช่นตัวอักษรที่ยังไม่ได้อัด)
                const allFiles = ids.every((id) => id && hasFile(o.lang + '/' + id));
                if ((ids.length > 1 || !ids[0]) && !allFiles && fallbackText) {
                    if (o.tts) {
                        const p = speak(fallbackText, o.lang, o.volume);
                        if (p) { await p; return; }
                    }
                    const first = window.RFVoiceCues && RFVoiceCues.get(ids[0]);
                    if (first && first.chime) await chime(o.volume);
                    return;
                }
                for (const id of ids) {
                    if (my !== token || !id) return;
                    await playOne(id, o, my);
                }
            };
            queue = queue.then(run, run);
            return queue;
        },

        chime(volume) { return chime(volume == null ? 0.8 : volume); },
    };

    // บางเบราว์เซอร์โหลดรายชื่อเสียงสังเคราะห์ทีหลัง — ปลุกไว้ก่อน
    if ('speechSynthesis' in window) { try { speechSynthesis.getVoices(); } catch (e) { /* */ } }

    window.RFVoice = RFVoice;
})();
