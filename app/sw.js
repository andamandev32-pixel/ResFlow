/**
 * ResFlow — service worker ของคีออสก์ (P4)
 * ══════════════════════════════════════════════════════════════════
 * หน้าที่เดียว: เปิดหน้าคีออสก์ได้แม้ต่อเซิร์ฟเวอร์ในร้านไม่ติด (ไฟดับ/รีบูต/สายหลุด)
 *
 * กลยุทธ์ "เน็ตก่อน แคชทีหลัง" — มีเน็ตได้ไฟล์ใหม่ล่าสุดเสมอ (แก้ปัญหาเบราว์เซอร์
 * ค้าง JS เก่าไปในตัว) ต่อไม่ติดจึงใช้สำเนาที่เก็บไว้
 *
 * ⚠️ ไม่แตะ /api/ เลย — ข้อมูลและคำสั่งต้องไปถึงเซิร์ฟเวอร์จริงหรือล้มให้หน้าเว็บรู้
 *    (เมนูตอนออฟไลน์มาจาก rf-kiosk-cache.js ไม่ใช่จากที่นี่)
 * ⚠️ ทำงานเฉพาะ HTTPS/localhost หรือ Chrome ที่เปิดด้วย
 *    --unsafely-treat-insecure-origin-as-secure (ดู ops/README.md)
 */
const CACHE = 'resflow-kiosk-v4';

// โครงหน้าคีออสก์ — เก็บตั้งแต่ติดตั้ง เพราะไฟล์ที่โหลดก่อน SW พร้อมจะไม่ผ่าน fetch ด้านล่าง
const SHELL = [
    'kiosk.html',
    'js/cf-config.js',
    '../shared/cf-consts.js', '../shared/cf-slip-rules.js', '../shared/rf-settings.js', '../shared/cf-flow.js',
    '../shared/cf-pricing.js', '../shared/cf-rules.js', '../shared/cf-perms.js',
    '../shared/rf-i18n.js', '../shared/rf-voice-cues.js', 'js/rf-voice.js',
    'js/cf-data.js', 'js/cf-store.js', 'js/cf-auth.js', 'js/cf-api.js', 'js/cf-boot.js',
    'js/rf-kiosk-cache.js', 'js/cf-app.js', 'js/cf-orders.js',
    'js/cf-kiosk-art.js', 'js/cf-kiosk-core.js', 'js/page-kiosk.js',
    '../design-system-2/css/ds-tokens.css', '../design-system-2/css/ds-base.css',
    'css/rf-fonts.css', 'css/ds-cafeflow-theme.css', 'css/cf-kiosk.css', 'css/rf-brand.css',
    'fonts/anuphan-latin-ext.woff2', 'fonts/anuphan-latin.woff2', 'fonts/anuphan-thai.woff2', 'fonts/anuphan-vietnamese.woff2',
    'img/brand/logo.png',
];

self.addEventListener('install', (ev) => {
    ev.waitUntil((async () => {
        const c = await caches.open(CACHE);
        // ทีละไฟล์ — ไฟล์เดียวหายไม่ควรทำให้ทั้งชุดติดตั้งไม่ได้
        await Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => {})));
        await self.skipWaiting();
    })());
});

self.addEventListener('activate', (ev) => {
    ev.waitUntil((async () => {
        const keys = await caches.keys();
        await Promise.all(keys.filter((k) => k.startsWith('resflow-kiosk-') && k !== CACHE).map((k) => caches.delete(k)));
        await self.clients.claim();
    })());
});

function cacheable(req) {
    if (req.method !== 'GET') return false;
    const u = new URL(req.url);
    if (u.origin === self.location.origin) return !u.pathname.startsWith('/api/');
    // ฟอนต์ Anuphan จาก Google Fonts — ออฟไลน์แล้วตัวหนังสือไม่ควรเปลี่ยนหน้าตา
    return u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com';
}

self.addEventListener('fetch', (ev) => {
    const req = ev.request;
    if (!cacheable(req)) return;
    ev.respondWith((async () => {
        const c = await caches.open(CACHE);
        try {
            const res = await fetch(req);
            if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()).catch(() => {});
            return res;
        } catch (err) {
            // หน้าเว็บมี ?device= / ?o= ต่อท้ายได้ — หน้าเดียวกัน
            const hit = await c.match(req, { ignoreSearch: req.mode === 'navigate' });
            if (hit) return hit;
            throw err;
        }
    })());
});
