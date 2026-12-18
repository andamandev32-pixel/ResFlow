/**
 * ResFlow HQ — ตัวช่วยร่วมของหน้าเว็บส่วนกลาง
 *   HQ.api(method, path, body) · HQ.esc · HQ.baht · HQ.int · HQ.when · HQ.ago
 *   HQ.views[name] = { title, render(host) } — มุมมองแต่ละหน้า ลงทะเบียนจากไฟล์ hq-*.js
 */
(function () {
    'use strict';
    const K_USER = 'rf.hq.user';

    const HQ = {
        views: {},
        branches: [],          // แคชรายชื่อสาขา (ใช้ทำตัวเลือกในหลายหน้า)

        user() { try { return JSON.parse(sessionStorage.getItem(K_USER)) || null; } catch (e) { return null; } },
        /** สาขาที่เลือกดูอยู่ ('' = ทุกสาขา) — ใช้ร่วมกันทั้งเมนูข้าง ภาพรวม และออเดอร์สด */
        get branchId() {
            const id = sessionStorage.getItem('rf.hq.branch') || '';
            return !this.branches.length || this.branches.some((b) => b.id === id) ? id : '';
        },
        set branchId(id) { sessionStorage.setItem('rf.hq.branch', id || ''); },

        canEdit() { const u = this.user(); return !!u && ['OWNER', 'ADMIN'].includes(u.role); },

        async api(method, path, body) {
            const r = await fetch(path, {
                method, credentials: 'same-origin', cache: 'no-store',
                headers: body === undefined ? {} : { 'content-type': 'application/json' },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
            const j = await r.json().catch(() => null);
            if (r.status === 401 && !path.startsWith('/api/hq/login')) {
                sessionStorage.removeItem(K_USER);
                location.href = 'login.html' + location.hash;
                throw new Error('กรุณาเข้าสู่ระบบ');
            }
            if (!r.ok) throw new Error((j && j.error) || 'ระบบส่วนกลางขัดข้อง (' + r.status + ')');
            return j;
        },

        async loadBranches() {
            this.branches = (await this.api('GET', '/api/hq/branches')).branches;
            return this.branches;
        },

        esc(s) {
            return String(s == null ? '' : s).replace(/[&<>"']/g,
                (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        },
        baht(n) { return '฿' + Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); },
        int(n) { return Number(n || 0).toLocaleString('th-TH'); },
        when(t) {
            if (!t) return '—';
            return new Date(t).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        },
        ago(t) {
            if (!t) return 'ยังไม่เคย';
            const s = Math.max(0, Math.round((Date.now() - new Date(t)) / 1000));
            if (s < 60) return s + ' วินาทีที่แล้ว';
            if (s < 3600) return Math.round(s / 60) + ' นาทีที่แล้ว';
            if (s < 86400) return Math.round(s / 3600) + ' ชั่วโมงที่แล้ว';
            return Math.round(s / 86400) + ' วันที่แล้ว';
        },
        today() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); },

        /** สถานะสาขาเป็นคำ + จุดสี (สถานะต้องมีคำกำกับเสมอ) */
        branchStatus(b) {
            if (!b.paired) return '<span class="hq-status"><span class="hq-dot off"></span>ยังไม่จับคู่</span>';
            if (!b.online) return '<span class="hq-status"><span class="hq-dot warn"></span>ออฟไลน์</span>';
            return '<span class="hq-status"><span class="hq-dot ok"></span>ออนไลน์</span>';
        },
        branchOptions(selected, withAll) {
            return (withAll ? `<option value="">${withAll}</option>` : '') + this.branches.map((b) =>
                `<option value="${this.esc(b.id)}" ${b.id === selected ? 'selected' : ''}>${this.esc(b.code)} · ${this.esc(b.name)}</option>`).join('');
        },
        toast(msg, type) { if (window.showToast) showToast(msg, type || 'success', type === 'error' ? 5000 : 3000); },
        empty(title, desc) {
            return `<div class="ds-empty-state"><div class="ds-empty-state-title">${title}</div>
                ${desc ? `<div class="ds-empty-state-desc">${desc}</div>` : ''}</div>`;
        },
        /* ── ชิ้นส่วนฟอร์มใน drawer หน้าตาเดียวกับสาขา (CFApp.card / row / boxSel / multiSel · สไตล์จาก cf-app.css)
           ค่าที่เลือกอ่านจาก DOM: ปุ่มที่มี .active — ไม่ต้องเก็บ state แยก */
        DRAWER_W: 'min(880px, calc(100vw - 48px))',
        card(title, body, o = {}) {
            return `<div class="cf-set-card"><div class="cf-set-head">${title}${o.hint ? `<small>${o.hint}</small>` : ''}${o.action || ''}</div>
                <div class="${o.flush ? '' : 'cf-set-body'}">${body}</div></div>`;
        },
        row(title, desc, ctl) {
            return `<div class="cf-set-row"><div class="cf-set-text"><div class="cf-set-title">${title}</div>${
                desc ? `<div class="cf-set-desc">${desc}</div>` : ''}</div><div class="cf-set-ctl">${ctl}</div></div>`;
        },
        boxes(id, items, selected, multi, after) {
            return `<div class="cf-boxsel ${multi ? 'is-multi' : ''}" id="${id}" role="group">${items.map(([v, label]) => {
                const on = selected.includes(v);
                return `<button type="button" class="ds-seg ${on ? 'active' : ''}" data-v="${this.esc(v)}" aria-pressed="${on}"
                    onclick="HQ.box(this)${after ? ';' + after : ''}">${this.esc(label)}</button>`;
            }).join('')}</div>`;
        },
        onOff(id, on) { return this.boxes(id, [['1', 'เปิด'], ['0', 'ปิด']], [on ? '1' : '0']); },
        /** กดกล่องเลือก — เลือกได้ 1 ย้ายกรอบ · หลายอย่างสลับทีละตัว */
        box(btn) {
            const host = btn.parentElement;
            const set = (b, on) => { b.classList.toggle('active', on); b.setAttribute('aria-pressed', on); };
            if (host.classList.contains('is-multi')) set(btn, !btn.classList.contains('active'));
            else host.querySelectorAll(':scope > .ds-seg').forEach((b) => set(b, b === btn));
        },
        picked(id) { return Array.from(document.querySelectorAll(`#${id} > .ds-seg.active`)).map((b) => b.dataset.v); },
        isOn(id) { return this.picked(id)[0] === '1'; },

        header(icon, title, sub, actions) {
            return `<div class="page-header"><div>
                <div class="page-title"><i data-lucide="${icon}" class="mi"></i><span>${title}</span></div>
                ${sub ? `<div class="page-subtitle">${sub}</div>` : ''}</div>
                ${actions ? `<div class="section-actions">${actions}</div>` : ''}</div>`;
        },
    };

    // ไม่มีผู้ใช้ในแท็บนี้ → ไปหน้าเข้าสู่ระบบก่อนวาดอะไร
    if (!/login\.html$/.test(location.pathname) && !HQ.user()) location.replace('login.html' + location.hash);

    window.HQ = HQ;
})();
