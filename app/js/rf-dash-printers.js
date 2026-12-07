/**
 * ResFlow — จัดการเครื่องพิมพ์ในหน้าภาพรวม (§19) · ยกจาก cafeflow page-dashboard.js
 * ══════════════════════════════════════════════════════════════════
 * เพิ่มเมธอดเข้า DashPage (โหลดหลัง page-dashboard.js) — ไม่ไปแก้ไฟล์ของหน้าโดยตรง
 *   DashPage.openPrinters()   รายการเครื่อง + แต่ละส่วนพิมพ์ที่ไหน
 *   DashPage.editPrinter(id)  ฟอร์มเพิ่ม/แก้ (LAN · USB · กระดาษ · แบบเครื่อง · สำรอง · ผูกคีออสก์)
 *   DashPage.openFailedJobs() งานที่พิมพ์ไม่ออก — พิมพ์ซ้ำ / ย้ายเครื่อง / ไม่ต้องพิมพ์
 * ที่เดียวของทั้งร้าน: เซิร์ฟเวอร์เป็นคนพิมพ์ให้ทุกส่วน จึงไม่ใส่ไว้ในหน้าครัว/แคชเชียร์
 */
Object.assign(DashPage, {

    printers() { return CFStore.all('devices').filter((d) => d.type === 'PRINTER'); },
    kiosks() { return CFStore.all('devices').filter((d) => d.type === 'KIOSK'); },
    kioskName(id) { const k = CFStore.byId('devices', id); return k ? k.name : id; },

    /** ตั้งค่าครบพอให้ส่งงานได้ไหม — ตรงกับ targetOf() ใน api/src/print/worker.js */
    printerReady(p) {
        if (p.conn === 'USB' && p.kioskId) return true;     // เสียบที่ตู้ — ตู้พิมพ์เอง
        return p.conn === 'USB' ? !!p.printerUsb : !!p.printerHost;
    },

    printerConnText(p) {
        if (p.conn === 'USB' && p.kioskId && !p.printerUsb) return 'USB · เสียบที่ตู้คีออสก์';
        if (p.conn === 'USB') return 'USB · ' + (p.printerUsb || 'ยังไม่ได้เลือก');
        return p.printerHost ? 'LAN · ' + p.printerHost + ':' + (p.printerPort || 9100) : 'LAN · ยังไม่ได้ใส่ IP';
    },

    /** เครื่องที่ส่วนนี้จะพิมพ์ออกจริง — กฎเดียวกับ printerFor() ฝั่งเซิร์ฟเวอร์ (station = null คือเคาน์เตอร์) */
    printerForStation(station) {
        const act = this.printers().filter((p) => p.active !== false && !p.kioskId)
            .sort((a, b) => (a.id < b.id ? -1 : 1));
        if (station) {
            return act.find((p) => p.assignedStation === station) || act.find((p) => !p.assignedStation) || null;
        }
        return act.find((p) => !p.assignedStation) || act[0] || null;
    },

    openPrinters() {
        CFApp.closeDrawers();
        const e = CFApp.esc;
        const sections = [null].concat(Object.keys(CF_STATIONS));

        const mapRows = sections.map((st) => {
            const p = this.printerForStation(st);
            const own = p && (p.assignedStation || null) === st;
            let where;
            if (!p) where = '<span class="status-badge danger">ไม่มีเครื่องพิมพ์</span>';
            else {
                where = `<div class="td-name">${e(p.name)}</div>` +
                    `<div class="td-sub">${e(this.printerConnText(p))}${own ? '' : ' · ใช้เครื่องเคาน์เตอร์แทน'}</div>`;
                if (!this.printerReady(p)) where += '<span class="status-badge danger">ตั้งค่าไม่ครบ</span>';
            }
            return `<tr>
                <td>${st ? CFApp.stationChip(st) : '<span class="sip-chip sip-chip-muted">ใบเสร็จ / เคาน์เตอร์</span>'}</td>
                <td>${where}</td>
            </tr>`;
        }).join('') + this.kiosks().map((k) => {
            // บัตรคิวไม่บังคับ — ไม่มีเครื่องก็แค่ไม่พิมพ์ จึงเป็นสีเทา ไม่ใช่แดง
            const p = this.printers().find((x) => x.kioskId === k.id && x.active !== false);
            const where = p
                ? `<div class="td-name">${e(p.name)}</div><div class="td-sub">${e(this.printerConnText(p))}</div>` +
                  (this.printerReady(p) ? '' : '<span class="status-badge danger">ตั้งค่าไม่ครบ</span>')
                : `<span class="text-muted">ยังไม่ได้ตั้งเครื่องพิมพ์บัตรคิว</span>
                   <button class="btn btn-outline btn-sm" style="margin-left:8px"
                           onclick="DashPage.editPrinter(null, '${e(k.id)}')">
                       <i data-lucide="plus" class="icon-sm"></i> ตั้งเครื่องพิมพ์ให้ตู้นี้</button>`;
            return `<tr>
                <td><span class="sip-chip sip-chip-muted">บัตรคิว · ${e(k.name)}</span></td>
                <td>${where}</td>
            </tr>`;
        }).join('');

        const list = this.printers().map((p) => `<tr>
                <td>
                    <div class="td-name">${e(p.name)}</div>
                    <div class="td-sub">${e(this.printerConnText(p))}</div>
                </td>
                <td>${p.kioskId ? `<span class="sip-chip sip-chip-muted">${e(this.kioskName(p.kioskId))}</span>`
                     : p.assignedStation ? CFApp.stationChip(p.assignedStation) : '<span class="sip-chip sip-chip-muted">เคาน์เตอร์</span>'}</td>
                <td class="cf-nowrap">${e(p.paperWidth || '80mm')}</td>
                <td>${p.active === false ? '<span class="status-badge inactive">ปิดใช้งาน</span>'
                     : this.printerReady(p) ? '<span class="status-badge active">ใช้งาน</span>'
                     : '<span class="status-badge danger">ตั้งค่าไม่ครบ</span>'}</td>
                <td class="cf-nowrap">
                    <button class="ds-icon-btn edit" title="แก้ไข" onclick="DashPage.editPrinter('${e(p.id)}')"><i data-lucide="pencil"></i></button>
                </td>
            </tr>`).join('');

        Drawer.open({
            title: 'เครื่องพิมพ์',
            width: '640px',
            contentHtml: `
                <div class="sip-field">
                    <div class="ds-note" style="display:flex;gap:8px;align-items:center;justify-content:space-between">
                        <span>งานที่พิมพ์ไม่ออก — ดูงานที่ค้าง สั่งพิมพ์ซ้ำ หรือย้ายไปเครื่องอื่น</span>
                        <button type="button" class="btn btn-outline btn-sm" onclick="DashPage.openFailedJobs()">
                            <i data-lucide="triangle-alert" class="icon-sm"></i> เปิดดู</button>
                    </div>
                </div>
                <div class="ds-section-label">แต่ละส่วนพิมพ์ที่ไหน</div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>ส่วน</th><th>พิมพ์ออกที่</th></tr></thead>
                        <tbody>${mapRows}</tbody>
                    </table>
                </div>
                <div class="ds-note" style="margin:6px 0 16px">
                    ส่วนที่ไม่มีเครื่องของตัวเองพิมพ์ออกที่เครื่องเคาน์เตอร์ · เปลี่ยนได้ที่ "ใช้พิมพ์ของส่วน" ของแต่ละเครื่อง
                </div>
                <div class="ds-section-label">รายการเครื่องพิมพ์</div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>เครื่อง</th><th>ส่วน</th><th>กระดาษ</th><th>สถานะ</th><th></th></tr></thead>
                        <tbody>${list || '<tr><td colspan="5" class="text-muted">ยังไม่มีเครื่องพิมพ์ — กด "เพิ่มเครื่องพิมพ์"</td></tr>'}</tbody>
                    </table>
                </div>`,
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                <button class="btn btn-primary" onclick="DashPage.editPrinter()">
                    <i data-lucide="plus" class="icon-sm"></i> เพิ่มเครื่องพิมพ์
                </button>`,
            onOpen: () => refreshIcons(),
        });
    },

    /** ฟอร์มเพิ่ม (ไม่ส่ง id) หรือแก้ไขเครื่องพิมพ์ · forKiosk = ปุ่มลัดตั้งเครื่องพิมพ์บัตรคิวให้ตู้ */
    editPrinter(id, forKiosk) {
        const p = id ? this.printers().find((x) => x.id === id) : null;
        if (id && !p) { showToast('ไม่พบเครื่องพิมพ์', 'error'); return; }
        this._pd = {
            id: p ? p.id : null,
            conn: p ? (p.conn || 'NETWORK') : forKiosk ? 'USB' : 'NETWORK',
            usb: p ? p.printerUsb || '' : '',
            usbList: null,            // null = ยังไม่ได้โหลด
            active: p ? p.active !== false : true,
        };
        const e = CFApp.esc;
        // เครื่องของคีออสก์เป็นเครื่องสำรองไม่ได้ — ไม่งั้นสลิปครัวไปโผล่ที่ตู้หน้าร้าน
        const others = this.printers().filter((x) => x.id !== (p && p.id) && x.active !== false && !x.kioskId);
        const station = p && !p.kioskId ? p.assignedStation || '' : '';
        const paper = p ? p.paperWidth || '80mm' : '80mm';
        const dots = p ? p.printDots || null : null;
        const seg = (idp, items, cur, fn) => `<div class="ds-segbar" id="${idp}">` + items.map(([v, l]) =>
            `<button type="button" class="ds-seg ${cur === v ? 'active' : ''}" onclick="${fn}('${v}')">${l}</button>`).join('') + '</div>';

        Drawer.open({
            title: p ? 'แก้ไขเครื่องพิมพ์' : 'เพิ่มเครื่องพิมพ์',
            width: '580px',
            contentHtml: `
                <div class="ds-section-label">เครื่อง</div>
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">ชื่อเครื่องพิมพ์</label>
                        <input class="sip-input" id="pName" placeholder="เช่น เครื่องพิมพ์ครัว"
                               value="${e(p ? p.name : forKiosk ? 'เครื่องพิมพ์บัตรคิว ' + this.kioskName(forKiosk) : '')}">
                    </div>
                    <div class="sip-field">
                        <label class="sip-label">ใช้พิมพ์ของส่วน</label>
                        <select class="sip-select" id="pStation" onchange="DashPage.pConn(DashPage._pd.conn)">
                            <option value="" ${station || forKiosk ? '' : 'selected'}>ใบเสร็จ / เคาน์เตอร์ (และส่วนที่ไม่มีเครื่องของตัวเอง)</option>
                            ${Object.keys(CF_STATIONS).map((st) => `<option value="${st}" ${station === st ? 'selected' : ''}>
                                ${e(CFApp.stationLabel(st))}</option>`).join('')}
                            ${this.kiosks().length ? `<optgroup label="บัตรคิวของคีออสก์">
                                ${this.kiosks().map((k) => `<option value="KIOSK:${e(k.id)}" ${(p ? p.kioskId : forKiosk) === k.id ? 'selected' : ''}>
                                    ${e(k.name)} (${e(k.id)})</option>`).join('')}
                            </optgroup>` : ''}
                        </select>
                    </div>
                </div>

                <div class="ds-section-label">การเชื่อมต่อ</div>
                <div class="sip-field">
                    ${seg('pConn', [['NETWORK', 'LAN / IP'], ['USB', 'USB']], this._pd.conn, 'DashPage.pConn')}
                </div>
                <div id="pNet">
                    <div class="form-row">
                        <div class="sip-field">
                            <label class="sip-label">IP ของเครื่องพิมพ์</label>
                            <input class="sip-input" id="pHost" inputmode="decimal" placeholder="192.168.1.50"
                                   value="${e(p && p.printerHost ? p.printerHost : '')}">
                        </div>
                        <div class="sip-field">
                            <label class="sip-label">พอร์ต</label>
                            <input class="sip-input" id="pPort" type="number" min="1" max="65535"
                                   value="${p && p.printerPort ? p.printerPort : 9100}">
                            <div class="ds-note">ปกติไม่ต้องแก้</div>
                        </div>
                    </div>
                </div>
                <div id="pUsb">
                    <div class="ds-note" id="pUsbKiosk" hidden>
                        ตู้อยู่คนละเครื่องกับเซิร์ฟเวอร์: เลือก <strong>เสียบที่ตัวตู้</strong> แล้วตั้งเป็นเครื่องพิมพ์หลักของเครื่องตู้นั้น
                        · ตู้อยู่บนเครื่องเซิร์ฟเวอร์: เลือกชื่อเครื่องพิมพ์ — บัตรออกขนาดจริง และกดพิมพ์ทดสอบได้
                    </div>
                    <div class="sip-field" id="pUsbServer">
                        <label class="sip-label">เลือกเครื่องพิมพ์ USB</label>
                        <div style="display:flex;gap:8px">
                            <select class="sip-select" id="pUsbSel" onchange="DashPage._pd.usb = this.value"></select>
                            <button type="button" class="btn btn-outline" onclick="DashPage.loadUsb()">
                                <i data-lucide="refresh-cw" class="icon-sm"></i> รีเฟรช
                            </button>
                        </div>
                        <div class="ds-note">
                            ต้องเสียบที่ <strong>เครื่องเซิร์ฟเวอร์ของร้าน</strong> และลงไดรเวอร์ให้ Windows เห็นก่อน
                            · ถ้าจะพิมพ์ที่จุดอื่นในร้าน ให้ใช้เครื่องพิมพ์แบบ LAN
                        </div>
                    </div>
                </div>

                <div class="ds-section-label">กระดาษและเครื่องสำรอง</div>
                <div class="form-row">
                    <div class="sip-field">
                        <label class="sip-label">ขนาดกระดาษ</label>
                        <select class="sip-select" id="pPaper">
                            <option value="80mm" ${paper === '80mm' ? 'selected' : ''}>80 มม.</option>
                            <option value="58mm" ${paper === '58mm' ? 'selected' : ''}>58 มม.</option>
                        </select>
                    </div>
                    <div class="sip-field">
                        <label class="sip-label">เครื่องสำรองเมื่อเครื่องนี้พิมพ์ไม่ออก</label>
                        <select class="sip-select" id="pFallback">
                            <option value="">ไม่มี</option>
                            ${others.map((x) => `<option value="${e(x.id)}" ${p && p.fallbackId === x.id ? 'selected' : ''}>
                                ${e(x.name)}</option>`).join('')}
                        </select>
                    </div>
                </div>
                <div class="sip-field">
                    <label class="sip-label">แบบเครื่องพิมพ์</label>
                    <select class="sip-select" id="pDots">
                        <option value="" ${dots ? '' : 'selected'}>แบบที่ 1 — มาตรฐาน (เครื่องส่วนใหญ่)</option>
                        <option value="180" ${dots === 512 || dots === 360 ? 'selected' : ''}>แบบที่ 2 — เครื่อง Epson รุ่นใหญ่</option>
                    </select>
                    <div class="ds-note">ถ้าพิมพ์ออกมาแล้วขอบขวาขาด ให้เลือกแบบที่ 2 แล้วกด "พิมพ์ทดสอบ" อีกครั้ง</div>
                </div>
                ${p ? `<div class="ds-section-label">สถานะ</div>
                <div class="sip-field">
                    ${seg('pActive', [['1', 'ใช้งาน'], ['0', 'ปิดใช้งาน']], this._pd.active ? '1' : '0', 'DashPage.pSetActive')}
                    <div class="ds-note">ปิดแทนการลบ — ประวัติงานพิมพ์เก่ายังอ้างถึงเครื่องนี้อยู่</div>
                </div>` : ''}`,
            footerHtml: `
                <button class="btn btn-outline" onclick="DashPage.openPrinters()">กลับ</button>
                <button class="btn btn-outline" id="pTestBtn" onclick="DashPage.testPrinter()">
                    <i data-lucide="printer" class="icon-sm"></i> พิมพ์ทดสอบ
                </button>
                <button class="btn btn-primary" onclick="DashPage.savePrinter()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก
                </button>`,
            onOpen: () => { this.pConn(this._pd.conn); refreshIcons(); },
        });
    },

    _pMark(id, v) {
        const bar = document.getElementById(id);
        if (bar) bar.querySelectorAll('.ds-seg').forEach((b) => {
            b.classList.toggle('active', (b.getAttribute('onclick') || '').includes(`('${v}')`));
        });
    },

    pConn(v) {
        this._pd.conn = v;
        this._pMark('pConn', v);
        document.getElementById('pNet').hidden = v !== 'NETWORK';
        document.getElementById('pUsb').hidden = v !== 'USB';
        // USB + คีออสก์ = เลือกได้ว่าเสียบที่ตัวตู้ (ค่าว่าง) หรือเครื่องพิมพ์บนเครื่องเซิร์ฟเวอร์
        const atKiosk = /^KIOSK:/.test((document.getElementById('pStation') || {}).value || '');
        document.getElementById('pUsbKiosk').hidden = !atKiosk;
        if (v === 'USB' && this._pd.usbList === null) this.loadUsb();
        else this.renderUsb();
    },

    pSetActive(v) {
        this._pd.active = v === '1';
        this._pMark('pActive', v);
    },

    async loadUsb() {
        const sel = document.getElementById('pUsbSel');
        if (sel) sel.innerHTML = '<option>กำลังค้นหาเครื่องพิมพ์…</option>';
        try {
            const r = await CFApi.get('/api/printers/usb');
            this._pd.usbList = r.printers || [];
        } catch (err) {
            this._pd.usbList = [];
            showToast(err.message || 'อ่านรายชื่อเครื่องพิมพ์ไม่ได้', 'error', 4000);
        }
        this.renderUsb();
    },

    renderUsb() {
        const sel = document.getElementById('pUsbSel');
        if (!sel || this._pd.usbList === null) return;
        const e = CFApp.esc;
        // เครื่องที่ต่อ USB จริงขึ้นก่อน — Windows มีเครื่องพิมพ์เสมือน (PDF, OneNote) ปนมาด้วยเสมอ
        const list = this._pd.usbList.slice().sort((a, b) => (b.usb ? 1 : 0) - (a.usb ? 1 : 0));
        const cur = this._pd.usb;
        if (cur && !list.some((x) => x.id === cur)) list.unshift({ id: cur, label: cur + ' (ไม่พบตอนนี้)' });
        const atKiosk = /^KIOSK:/.test((document.getElementById('pStation') || {}).value || '');
        sel.innerHTML = `<option value="">${atKiosk ? '— เสียบที่ตัวตู้ (ตู้พิมพ์เอง) —' : '— เลือกเครื่องพิมพ์ —'}</option>` +
            list.map((x) => `<option value="${e(x.id)}" ${x.id === cur ? 'selected' : ''}>${e(x.label)}</option>`).join('');
        if (!this._pd.usbList.length && !atKiosk) {
            sel.innerHTML = '<option value="">ไม่พบเครื่องพิมพ์ในเครื่องเซิร์ฟเวอร์</option>';
        }
    },

    /** พิมพ์ทดสอบด้วยค่าในฟอร์มตอนนี้ (ยังไม่ต้องบันทึก) — ใบทดสอบมีกรอบเต็มความกว้างที่ตั้งไว้ */
    async testPrinter() {
        const body = this.printerBody();
        if (!body) return;
        const btn = document.getElementById('pTestBtn');
        btn.disabled = true;
        try {
            await CFApi.post('/api/printers/test', body);
            showToast('ส่งใบทดสอบแล้ว — ดูกรอบรอบใบ: ต้องเห็นครบทั้งซ้ายและขวา', 'success', 6000);
        } catch (err) {
            showToast(err.message || 'พิมพ์ทดสอบไม่สำเร็จ', 'error', 6000);
        } finally {
            btn.disabled = false;
        }
    },

    async savePrinter() {
        const body = this.printerBody();
        if (!body) return;
        try {
            if (this._pd.id) await CFStore.cmd('PATCH', '/api/printers/' + encodeURIComponent(this._pd.id), body);
            else await CFStore.cmd('POST', '/api/printers', body);
            showToast('บันทึกเครื่องพิมพ์แล้ว', 'success');
            this.openPrinters();
        } catch (err) {
            showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000);
        }
    },

    /** อ่านฟอร์มเครื่องพิมพ์ — null = กรอกไม่ครบ (แจ้งแล้ว) · ใช้ทั้งบันทึกและพิมพ์ทดสอบ */
    printerBody() {
        const d = this._pd;
        const val = (id) => (document.getElementById(id) || {}).value;
        const isKiosk = /^KIOSK:/.test(val('pStation') || '');
        const body = {
            name: (val('pName') || '').trim(),
            conn: d.conn,
            // ค่าในช่องเดียวกันเป็นได้ทั้งสถานี (BAR) และคีออสก์ (KIOSK:KIOSK-01)
            station: isKiosk ? null : (val('pStation') || null),
            kiosk: isKiosk ? val('pStation').slice(6) : null,
            paperWidth: val('pPaper'),
            // 180 dpi: จำนวนจุดขึ้นกับกระดาษ — เก็บเป็นจุดเพื่อให้ตัววาดใช้ได้ตรง ๆ
            dots: val('pDots') === '180' ? (val('pPaper') === '58mm' ? 360 : 512) : null,
            fallbackId: val('pFallback') || null,
            active: d.active,
        };
        if (!body.name) { showToast('ต้องตั้งชื่อเครื่องพิมพ์', 'error'); return null; }
        if (d.conn === 'NETWORK') {
            body.host = (val('pHost') || '').trim();
            body.port = parseInt(val('pPort'), 10) || 9100;
            if (!body.host) { showToast('ต้องใส่ IP ของเครื่องพิมพ์', 'error'); return null; }
        } else {
            body.usb = d.usb || '';           // คีออสก์ + ค่าว่าง = เสียบที่ตัวตู้ (ล้างค่าเดิมทิ้ง)
            if (!body.usb && !body.kiosk) { showToast('ต้องเลือกเครื่องพิมพ์ USB', 'error'); return null; }
        }
        return body;
    },

    /* ══════════════════════════════════════════════════════
       งานที่พิมพ์ไม่ออก
       ══════════════════════════════════════════════════════ */
    DOC_LABEL: { KITCHEN_SLIP: 'สลิปครัว', RECEIPT: 'ใบเสร็จ', PAYMENT_TICKET: 'บัตรคิว',
                 CLOSING: 'ใบสรุปปิดรอบ', VISIT_QR: 'ใบ QR ประจำโต๊ะ' },

    async failedJobs() {
        try { return (await CFApi.get('/api/print/queue')).failed || []; }
        catch (err) { return []; }
    },

    failedHtml(jobs) {
        const e = CFApp.esc;
        if (!jobs.length) return '<div class="ds-note">ไม่มีงานที่พิมพ์ไม่ออก</div>';
        const printers = this.printers().filter((d) => d.active !== false && !d.kioskId);
        return jobs.map((j) => `
            <div class="sip-field" id="fj-${e(j.id)}" style="border-bottom:1px solid var(--border-hairline,#ddd);padding-bottom:12px">
                <div style="display:flex;justify-content:space-between">
                    <strong>${e(this.DOC_LABEL[j.doc_type] || j.doc_type)}${j.order_no ? ' · ' + e(j.order_no) : ''}</strong>
                    <span class="text-muted">${CFApp.time(j.created_at)}</span>
                </div>
                <div class="td-sub">เครื่อง ${e(j.printer || 'ไม่ได้ระบุ')} — ${e(j.last_error || 'พิมพ์ไม่ออก')}</div>
                <div style="display:flex;gap:8px;margin-top:6px">
                    <select class="sip-select" id="fjTo-${e(j.id)}" aria-label="พิมพ์ที่เครื่อง">
                        ${printers.map((p) => `<option value="${e(p.id)}" ${p.id === j.device_id ? 'selected' : ''}>
                            ${e(p.name)}${p.id === j.device_id ? ' (เครื่องเดิม)' : ''}</option>`).join('')}
                    </select>
                    <button class="btn btn-primary btn-sm" onclick="DashPage.retryJob('${e(j.id)}')">
                        <i data-lucide="printer" class="icon-sm"></i> พิมพ์ซ้ำ</button>
                    <button class="btn btn-outline btn-sm" onclick="DashPage.dismissJob('${e(j.id)}')">ไม่ต้องพิมพ์</button>
                </div>
            </div>`).join('');
    },

    async openFailedJobs() {
        const jobs = await this.failedJobs();
        Drawer.open({
            title: 'งานที่พิมพ์ไม่ออก (' + jobs.length + ')',
            width: '580px',
            contentHtml: `
                <div class="ds-note" style="margin-bottom:12px">
                    เช็กเครื่องพิมพ์ก่อน: กระดาษหมด · ฝาเปิด · สายหลุด · ไฟไม่เข้า แล้วกด "พิมพ์ซ้ำ"
                    · เครื่องเดิมยังใช้ไม่ได้ เลือกเครื่องอื่นในช่องด้านซ้ายก่อนกด
                </div>
                <div id="failedList">${this.failedHtml(jobs)}</div>`,
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    async refreshFailedJobs() {
        const el = document.getElementById('failedList');
        if (el) { el.innerHTML = this.failedHtml(await this.failedJobs()); refreshIcons(); }
    },

    async retryJob(id) {
        const sel = document.getElementById('fjTo-' + id);
        try {
            await CFApi.post('/api/print/jobs/' + encodeURIComponent(id) + '/retry', { deviceId: sel ? sel.value : null });
            showToast('ส่งไปพิมพ์ใหม่แล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'สั่งพิมพ์ซ้ำไม่สำเร็จ', 'error', 4000);
        }
        this.refreshFailedJobs();
    },

    async dismissJob(id) {
        try {
            await CFApi.post('/api/print/jobs/' + encodeURIComponent(id) + '/dismiss', {});
            showToast('นำออกจากรายการแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'ทำรายการไม่สำเร็จ', 'error', 4000);
        }
        this.refreshFailedJobs();
    },
});
