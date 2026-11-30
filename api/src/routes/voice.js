/**
 * ResFlow — รายชื่อไฟล์เสียงที่ร้านอัดไว้ (P5)
 * ══════════════════════════════════════════════════════════════════
 * ไฟล์อยู่ที่ app/audio/<th|en>/<cue>.mp3 (เสิร์ฟแบบไฟล์ธรรมดาผ่าน /app/)
 * หน้าเว็บถามรายการนี้ครั้งเดียวตอนเปิด เพื่อไม่ต้องลองโหลดไฟล์ที่ไม่มี (404 รกคอนโซล
 * และทำให้เสียงช้า) — ไฟล์ไหนไม่มีก็ใช้เสียงสังเคราะห์แทนทันที
 *
 * v = เวลาแก้ไฟล์ล่าสุด ใช้เป็น ?v= ให้เบราว์เซอร์/service worker ได้ไฟล์ใหม่เมื่ออัดทับ
 * ไม่ต้องล็อกอิน: เป็นรายชื่อไฟล์สาธารณะที่ใครก็โหลดได้อยู่แล้ว
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { CUES } = require('../../../shared/rf-voice-cues');

const KNOWN = new Set(CUES.map((c) => c.id));

function listVoiceFiles(root) {
    const out = [];
    for (const lang of ['th', 'en']) {
        const dir = path.join(root, 'app', 'audio', lang);
        let names = [];
        try { names = fs.readdirSync(dir); } catch { continue; }
        for (const n of names) {
            const m = /^([a-z0-9_]+)\.mp3$/.exec(n);
            if (!m || !KNOWN.has(m[1])) continue;        // ไฟล์ชื่อผิดไม่นับ — ดูรายการชื่อใน docs/VOICE_SCRIPT.md
            const st = fs.statSync(path.join(dir, n));
            if (!st.isFile() || st.size < 200) continue;  // ไฟล์ว่าง/เสีย
            out.push({ path: lang + '/' + n, v: Math.floor(st.mtimeMs) });
        }
    }
    return out;
}

function registerVoice(app, { root }) {
    app.get('/api/voice/files', async (req, reply) => {
        reply.header('Cache-Control', 'no-store');
        return { files: listVoiceFiles(root) };
    });
}

module.exports = { registerVoice, listVoiceFiles };
