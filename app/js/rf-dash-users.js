/**
 * ResFlow — จัดการผู้ใช้ในหน้าภาพรวม (§29) · ยกจาก cafeflow page-dashboard.js
 * ══════════════════════════════════════════════════════════════════
 * เพิ่มเมธอดเข้า DashPage (โหลดหลัง page-dashboard.js) — แทน openUsers() แบบอ่านอย่างเดียว
 *   DashPage.openUsers()          รายชื่อ + ตารางสิทธิ์ · เพิ่มผู้ใช้
 *   DashPage.editUser(id)         เพิ่ม/แก้ (ชื่อผู้ใช้ตั้งแล้วแก้ไม่ได้ · ลบไม่ได้ ปิดใช้งานแทน)
 *   DashPage.resetPassword(id)    แอดมินตั้งรหัสใหม่ให้คนอื่น
 * กันพลาดที่เซิร์ฟเวอร์ (api/src/routes/auth.js): แอดมินคนสุดท้าย · ลดสิทธิ์/ปิดบัญชีตัวเอง
 */
Object.assign(DashPage, {

    openUsers() {
        CFApp.closeDrawers();
        const e = CFApp.esc;
        const keys = [
            ['MENU_EDIT', 'เมนู'], ['PRICE_EDIT', 'ราคา'], ['PAY_RECEIVE', 'รับชำระ'],
            ['PAY_OVERRIDE', 'ยืนยันแทน'], ['KITCHEN', 'ครัว'], ['REPORT', 'รายงาน'],
            ['SHIFT_CLOSE', 'ปิดรอบ'], ['USER_MANAGE', 'ผู้ใช้'], ['ORDER_TAKE', 'รับออเดอร์'], ['ORDER_VOID', 'ยกเลิกรายการ'],
        ];
        const mark = (v) => v === true ? '<span class="cf-perm-yes" title="ได้">✓</span>'
                          : v === 'LIMITED' ? '<span class="sip-chip sip-chip-amber">จำกัด</span>'
                          : '<span class="cf-perm-no">—</span>';
        const weak = new Set((this._weak || []).map((w) => w.id));
        // เพดานยืนยันแทนมีผลเฉพาะแคชเชียร์ — บทบาทอื่นไม่ต้องโชว์ตัวเลข
        const limitText = (u) => u.role === 'ADMIN' || u.role === 'MANAGER' ? 'ไม่จำกัด'
            : u.role !== 'CASHIER' ? '—'
            : u.overrideLimit == null ? 'ตามค่าร้าน' : CFApp.baht(u.overrideLimit);
        // ใช้งานอยู่ขึ้นก่อน · ปิดใช้งานไว้ท้าย
        const list = CFStore.all('users').slice()
            .sort((a, b) => (b.active - a.active) || a.username.localeCompare(b.username));
        const users = list.map((u) => `<tr>
                <td><div class="td-name">${e(u.name)}</div><div class="td-sub">${e(u.username)}</div></td>
                <td><span class="sip-chip sip-chip-muted">${e(CF_ROLE_LABEL[u.role] || u.role)}</span></td>
                <td>${limitText(u)}</td>
                <td>${!u.active ? '<span class="status-badge inactive">ปิดใช้งาน</span>'
                    : weak.has(u.id) ? '<span class="status-badge danger" title="ยังใช้รหัสผ่านตั้งต้น — ควรตั้งใหม่">รหัสตั้งต้น</span>'
                    : '<span class="status-badge active">ใช้งาน</span>'}</td>
                <td style="white-space:nowrap;text-align:right">
                    <button class="btn btn-outline btn-sm" title="แก้ไข" onclick="DashPage.editUser('${e(u.id)}')">
                        <i data-lucide="pencil" class="icon-sm"></i></button>
                    ${u.active ? `<button class="btn btn-outline btn-sm" title="ตั้งรหัสผ่านใหม่" onclick="DashPage.resetPassword('${e(u.id)}')">
                        <i data-lucide="key-round" class="icon-sm"></i></button>` : ''}
                </td>
            </tr>`).join('');

        const matrix = Object.keys(CF_PERMS).map((role) => `<tr>
                <td>${e(CF_ROLE_LABEL[role] || role)}</td>
                ${keys.map(([k]) => `<td>${mark(CF_PERMS[role][k])}</td>`).join('')}
            </tr>`).join('');

        this.panel({
            title: 'ผู้ใช้และสิทธิ์',
            width: CFApp.DRAWER_W,
            contentHtml: CFApp.card('บัญชีผู้ใช้', `
                    <div class="table-responsive">
                        <table class="data-table compact">
                            <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>เพดานยืนยันแทน</th><th>สถานะ</th><th></th></tr></thead>
                            <tbody>${users}</tbody>
                        </table>
                    </div>`, { flush: true, hint: 'ลบบัญชีไม่ได้ (ประวัติขายอ้างอยู่) — ปิดใช้งานแทน' }) +
                CFApp.card('สิทธิ์ตามบทบาท', `
                    <div class="table-responsive"><table class="cf-perm">
                        <thead><tr><th>บทบาท</th>${keys.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
                        <tbody>${matrix}</tbody>
                    </table></div>`, { flush: true }),
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                <button class="btn btn-primary" onclick="DashPage.editUser(null)">
                    <i data-lucide="user-plus" class="icon-sm"></i> เพิ่มผู้ใช้</button>`,
            onOpen: () => refreshIcons(),
        });
    },

    /**
     * เพิ่ม / แก้ไขผู้ใช้ (แอดมิน) — id = null คือเพิ่มใหม่
     * ชื่อผู้ใช้ตั้งแล้วแก้ไม่ได้ (ใช้ล็อกอิน + อยู่ในประวัติ) · ลบไม่ได้ ปิดใช้งานแทน
     * กันพลาดที่เซิร์ฟเวอร์: แอดมินคนสุดท้าย · ลดสิทธิ์/ปิดบัญชีตัวเอง
     * สถานะเก็บใน _ud (เดิมอ่านช่องติ๊กจาก DOM) — กล่อง เปิด|ปิด แบบเดียวกับทุกฟอร์ม
     */
    editUser(id) {
        const e = CFApp.esc;
        const u = id ? CFStore.byId('users', id) : null;
        if (id && !u) return;
        const me = CFAuth.session() && CFAuth.session().userId;
        const self = u && u.id === me;
        const role = u ? u.role : 'CASHIER';
        this._ud = { active: u ? !!u.active : true, self: !!self };
        const roleOpts = Object.keys(CF_PERMS).map((r) =>
            `<option value="${r}" ${r === role ? 'selected' : ''}>${e(CF_ROLE_LABEL[r])}</option>`).join('');
        Drawer.open({
            title: u ? 'แก้ไขผู้ใช้ — ' + e(u.name) : 'เพิ่มผู้ใช้',
            width: CFApp.DRAWER_W,
            contentHtml: CFApp.card('บัญชี', `
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">ชื่อผู้ใช้ (ใช้ล็อกอิน)</label>
                        ${u ? `<input class="sip-input" value="${e(u.username)}" disabled>
                               <div class="ds-note">ตั้งแล้วเปลี่ยนไม่ได้</div>`
                            : `<input class="sip-input" id="ufUser" autocomplete="off" placeholder="เช่น somchai"
                                      oninput="this.value=this.value.toLowerCase()">
                               <div class="ds-note">3–30 ตัว · a-z 0-9 . _ -</div>`}
                    </div>
                    <div class="sip-field">
                        <label class="sip-label">ชื่อที่แสดง</label>
                        <input class="sip-input" id="ufName" value="${u ? e(u.name) : ''}" placeholder="เช่น สมชาย ใจดี">
                    </div>
                </div>`) +
                CFApp.card('บทบาท', `
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">บทบาท</label>
                        <select class="sip-select" id="ufRole" ${self ? 'disabled' : ''}
                                onchange="document.getElementById('ufLimitBox').hidden = this.value !== 'CASHIER'">${roleOpts}</select>
                        ${self ? '<div class="ds-note">เปลี่ยนบทบาทของตัวเองไม่ได้ — ให้แอดมินอีกคนทำ</div>' : ''}
                    </div>
                    <div class="sip-field" id="ufLimitBox" ${role === 'CASHIER' ? '' : 'hidden'}>
                        <label class="sip-label">เพดานยืนยันแทน (บาท)</label>
                        <input class="sip-input" id="ufLimit" type="number" min="0" step="1"
                               value="${u && u.overrideLimit != null ? e(u.overrideLimit) : ''}" placeholder="ว่าง = ใช้ค่าตั้งของร้าน">
                        <div class="ds-note">ยอดสูงสุดที่แคชเชียร์คนนี้กดยืนยันการชำระแทนระบบได้</div>
                    </div>
                </div>`, { hint: 'แต่ละบทบาททำอะไรได้ ดูที่ "สิทธิ์ตามบทบาท" หน้าก่อน' }) +
                (u ? CFApp.card('สถานะบัญชี', `
                <div class="cf-set-row">
                    <div class="cf-set-text"><div class="cf-set-title">ใช้งานบัญชีนี้</div>
                        <div class="cf-set-desc">${self ? 'ปิดบัญชีของตัวเองไม่ได้' : 'ปิด = เข้าระบบไม่ได้ทันที ประวัติยังอยู่ครบ'}</div></div>
                    <div class="cf-set-ctl">${CFApp.onOff('ufActive', this._ud.active, "DashPage.uSet('active', $)", { disabled: self })}</div>
                </div>`, { flush: true }) : CFApp.card('รหัสผ่านเริ่มต้น', `
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">รหัสผ่าน (อย่างน้อย 6 ตัว)</label>
                        <input class="sip-input" id="ufPw" type="password" autocomplete="new-password">
                    </div>
                    <div class="sip-field">
                        <label class="sip-label">พิมพ์อีกครั้ง</label>
                        <input class="sip-input" id="ufPw2" type="password" autocomplete="new-password">
                    </div>
                </div>`)) +
                '<div class="ds-note">เปลี่ยนบทบาทหรือปิดใช้งาน → คนนั้นถูกออกจากระบบทุกเครื่องทันที</div>',
            footerHtml: `
                <button class="btn btn-outline" onclick="DashPage.openUsers()">กลับ</button>
                <button class="btn btn-primary" id="ufSave" onclick="DashPage.saveUser(${u ? `'${e(u.id)}'` : 'null'})">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => { refreshIcons(); setTimeout(() => document.getElementById(u ? 'ufName' : 'ufUser')?.focus(), 50); },
        });
    },
    uSet(k, v) {
        if (this._ud.self && k === 'active') return;
        this._ud[k] = v;
        CFApp.markBox('uf' + k[0].toUpperCase() + k.slice(1), v);
    },

    async saveUser(id) {
        const v = (x) => { const el = document.getElementById(x); return el ? el.value : undefined; };
        const body = { name: v('ufName'), role: v('ufRole'), overrideLimit: v('ufLimit') };
        if (id) {
            if (!this._ud.self) body.active = this._ud.active;
        } else {
            body.username = v('ufUser');
            body.password = v('ufPw');
            if (body.password !== v('ufPw2')) { showToast('รหัสผ่านสองช่องไม่ตรงกัน', 'error'); return; }
        }
        const btn = document.getElementById('ufSave');
        btn.disabled = true;
        try {
            const res = id ? await CFStore.cmd('patch', '/api/users/' + encodeURIComponent(id), body)
                           : await CFStore.cmd('post', '/api/users', body);
            showToast(id ? 'บันทึกแล้ว' + (res && res.kicked ? ' — คนนั้นถูกออกจากระบบ ต้องเข้าใหม่' : '')
                         : 'เพิ่มผู้ใช้ ' + body.username + ' แล้ว', 'success', 4000);
            await this.loadWeak();
            this.openUsers();
        } catch (err) {
            showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 5000);
            btn.disabled = false;
        }
    },

    /** บัญชีที่ยังใช้รหัสตั้งต้น — ใช้แค่ป้าย "รหัสตั้งต้น" ในรายชื่อ ไม่เด้งเตือน */
    async loadWeak() {
        if (!CFAuth.can('USER_MANAGE')) return;
        try { this._weak = (await CFApi.get('/api/users/weak-passwords')).users || []; }
        catch (err) { this._weak = []; }
    },

    resetPassword(id) {
        const u = CFStore.byId('users', id);
        if (!u) return;
        const e = CFApp.esc;
        Drawer.open({
            title: 'ตั้งรหัสผ่านใหม่ — ' + e(u.name),
            width: CFApp.DRAWER_W,
            contentHtml: CFApp.card('รหัสผ่านใหม่', `
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">รหัสผ่านใหม่ (อย่างน้อย 6 ตัว)</label>
                        <input class="sip-input" id="rpNew" type="password" autocomplete="new-password">
                    </div>
                    <div class="sip-field">
                        <label class="sip-label">พิมพ์อีกครั้ง</label>
                        <input class="sip-input" id="rpNew2" type="password" autocomplete="new-password">
                    </div>
                </div>`, { hint: `บัญชี ${e(u.username)} จะถูกออกจากระบบทุกเครื่อง แล้วต้องเข้าใหม่ด้วยรหัสนี้` }),
            footerHtml: `
                <button class="btn btn-outline" onclick="DashPage.openUsers()">กลับ</button>
                <button class="btn btn-primary" onclick="DashPage.saveResetPassword('${e(id)}')">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก</button>`,
            onOpen: () => { refreshIcons(); setTimeout(() => document.getElementById('rpNew')?.focus(), 50); },
        });
    },

    async saveResetPassword(id) {
        const a = document.getElementById('rpNew').value;
        if (a !== document.getElementById('rpNew2').value) { showToast('รหัสผ่านสองช่องไม่ตรงกัน', 'error'); return; }
        try {
            await CFApi.post('/api/users/' + encodeURIComponent(id) + '/password', { next: a });
            showToast('ตั้งรหัสผ่านใหม่แล้ว', 'success');
            await this.loadWeak();
            this.openUsers();
        } catch (err) {
            showToast(err.message || 'ตั้งรหัสผ่านไม่สำเร็จ', 'error', 4000);
        }
    },
});

// โหลดรายชื่อบัญชีที่ยังใช้รหัสตั้งต้นเงียบ ๆ ตอนเปิดหน้า (เฉพาะแอดมิน)
CFBoot.ready(() => { if (window.CFAuth && CFAuth.can('USER_MANAGE')) DashPage.loadWeak(); });
