/**
 * ResFlow — ตัวคุยกับคลาวด์ HQ (ฝั่งสาขา)
 * ที่เดียวที่รู้ URL และ token ของ HQ · ห้าม log token
 */
'use strict';

const AGENT = 'resflow-branch/0.6';

class HqError extends Error {
    constructor(status, message, data) { super(message); this.status = status; this.data = data; }
}

/**
 * เรียก HQ · timeoutMs ค่าเริ่ม 15 วิ (long-poll ส่งยาวกว่านี้เอง)
 * เน็ตหลุด → HqError(status 0) ให้ตัวเรียกจัดการ backoff
 */
async function hqFetch(node, method, path, body, opts) {
    opts = opts || {};
    if (!node || !node.hq_url) throw new HqError(0, 'ยังไม่ได้จับคู่กับ HQ');
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), opts.timeoutMs || 15000);
    const headers = { Accept: 'application/json', 'x-rf-agent': AGENT };
    if (node.hq_token) headers.Authorization = 'Bearer ' + node.hq_token;
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    Object.assign(headers, opts.headers || {});
    let res;
    try {
        res = await fetch(node.hq_url.replace(/\/+$/, '') + path, {
            method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctl.signal,
        });
    } catch (err) {
        throw new HqError(0, err.name === 'AbortError' ? 'HQ ไม่ตอบในเวลาที่กำหนด' : 'ติดต่อ HQ ไม่ได้');
    } finally { clearTimeout(t); }
    if (res.status === 304) return { notModified: true };
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { raw: text.slice(0, 200) }; }
    if (!res.ok) throw new HqError(res.status, (data && data.error) || 'HQ ตอบ ' + res.status, data);
    return data;
}

module.exports = { hqFetch, HqError, AGENT };
