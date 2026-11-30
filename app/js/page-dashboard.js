/** ResFlow — ภาพรวมผู้จัดการ (§25, §26, §30) */
const DashPage = {

    state: {},

    /* ══════════════════════════════════════════════════════
       RENDER — idempotent, ไม่อ่านค่าจาก DOM
       ══════════════════════════════════════════════════════ */
    render() {
        const e = CFApp.esc;
        const k = CFKpi.summary();
        const shift = CFStore.openShift();

        document.getElementById('shiftLine').textContent =
            shift
                ? 'รอบ ' + shift.id + ' · เปิดเมื่อ ' + CFApp.time(shift.openedAt) + ' · ' + CFApp.dateFull(shift.openedAt)
                : 'ยังไม่มีรอบการขายที่เปิดอยู่';

        /* ── ยอดขาย ── */
        const kpi = (icon, value, label, critical) => `
            <div class="sip-kpi ${critical ? 'critical' : ''}">
                <i data-lucide="${icon}" class="sip-kpi-icon icon-lg"></i>
                <div class="sip-kpi-value">${value}</div>
                <div class="sip-kpi-label">${label}</div>
            </div>`;

        document.getElementById('kpiSales').innerHTML =
            kpi('wallet',   CFApp.baht(k.sales),    'ยอดขายรอบนี้') +
            kpi('receipt',  CFApp.int(k.orderCount),'จำนวนออเดอร์') +
            kpi('calculator', CFApp.baht(k.avgOrder), 'เฉลี่ยต่อบิล') +
            kpi('banknote', CFApp.baht(k.cash),     'เงินสด') +
            kpi('qr-code',  CFApp.baht(k.qr),       'QR / โอน');

        /* ── การปฏิบัติงาน ── */
        document.getElementById('kpiOps').innerHTML =
            kpi('hourglass', CFApp.int(k.waitingPay), 'รอชำระเงิน', k.waitingPay > 4) +
            kpi('chef-hat',  CFApp.int(k.preparing),  'กำลังจัดเตรียม') +
            kpi('bell-ring', CFApp.int(k.ready),      'พร้อมรับ') +
            kpi('timer',     CFKpi.fmtSec(k.avgWaitSec), 'เวลารอชำระเฉลี่ย') +
            kpi('flame',     CFKpi.fmtSec(k.avgPrepSec), 'เวลาจัดเตรียมเฉลี่ย') +
            kpi('trending-up', k.throughput.toFixed(1), 'ออเดอร์ / ชม.');

        /* ── ภาระงานสถานี (§25) ── */
        document.getElementById('stationLoad').innerHTML = CFKpi.stationLoad().map((s) => {
            const cls = s.count >= 6 ? 'danger' : s.count >= 3 ? 'warn' : '';
            return `<div class="cf-load-row">
                        <div class="cf-load-name">${e(CFApp.stationLabel(s.station))}</div>
                        <div class="cf-load-track"><div class="cf-load-fill ${cls}" style="width:${s.count ? Math.max(6, s.pct) : 0}%"></div></div>
                        <div class="cf-load-val">${s.count} ใบ</div>
                    </div>`;
        }).join('');

        /* ── สินค้าหมด ── */
        const so = CFKpi.soldOutProducts();
        document.getElementById('soldOut').innerHTML = so.length
            ? '<div class="ds-chips">' + so.map((p) =>
                `<span class="sip-chip sip-chip-danger">${e(p.nameTh)}</span>`).join('') + '</div>' +
              `<div class="ds-note" style="margin-top:10px">แก้ได้ที่หน้า
                 <a href="menu.html">เมนูและสินค้า</a> — ปิดสวิตช์ "สินค้าหมดวันนี้"</div>`
            : '<div class="ds-empty-sm">ไม่มีสินค้าที่ปิดขายวันนี้</div>';

        /* ── กิจกรรมล่าสุด ── */
        const variant = (ev) => ({
            ORDER_CREATED: 'info', PAYMENT_RECEIVED: 'success', PAYMENT_VERIFIED: 'success',
            STATION_READY: 'info', PRINT: 'warning', PAYMENT_OVERRIDE: 'warning',
            PAYMENT_TIMEOUT: 'warning',
        }[ev] || 'info');

        document.getElementById('activity').innerHTML = CFStore.all('auditLogs').slice(0, 14).map((a) => {
            const o = a.orderId ? CFStore.byId('orders', a.orderId) : null;
            const isBad = ['CANCELLED', 'VOIDED', 'REFUNDED', 'PAYMENT_FAILED'].includes(a.newStatus);
            const v = isBad ? 'danger' : (a.newStatus === 'READY' ? 'success' : variant(a.eventType));
            const head = a.newStatus
                ? (o ? o.orderNo + ' → ' : '') + CFApp.statusLabel(a.newStatus)
                : (o ? o.orderNo + ' · ' : '') + this.eventLabel(a.eventType);
            return `<div class="ds-timeline-item ${v}">
                        <div class="flex flex-between gap-md">
                            <strong>${e(head)}</strong>
                            <span class="ds-timeline-time">${CFApp.timeSec(a.ts)}</span>
                        </div>
                        <div class="text-muted">${e(CFApp.actorName(a.actor))}${a.reason ? ' · ' + e(a.reason) : ''}</div>
                    </div>`;
        }).join('') || '<div class="ds-empty-sm">ยังไม่มีกิจกรรม</div>';

        CFApp.applyRoleGate();
        refreshIcons();
    },

    eventLabel(ev) {
        return {
            ORDER_CREATED: 'สร้างออเดอร์', PAYMENT_RECEIVED: 'รับชำระเงินสด',
            PAYMENT_VERIFIED: 'ยืนยันการชำระ', PAYMENT_OVERRIDE: 'ยืนยันโดยพนักงาน',
            PAYMENT_TIMEOUT: 'หมดเวลาชำระ', STATION_READY: 'สถานีพร้อม',
            PRINT: 'พิมพ์เอกสาร', STATUS_CHANGE: 'เปลี่ยนสถานะ',
            PRODUCT_UPDATE: 'แก้ไขสินค้า', SHIFT_CLOSE: 'ปิดรอบ',
        }[ev] || ev;
    },

    /* ══════════════════════════════════════════════════════
       DRAWER — อุปกรณ์ (§30)
       ══════════════════════════════════════════════════════ */
    /* ══════════════════════════════════════════════════════
       เชื่อมต่อส่วนกลาง (HQ · P6) — ผู้จัดการเห็นสถานะซิงก์ และจับคู่ด้วยรหัสจากหน้า HQ
       token ประจำสาขาอยู่ฝั่งเซิร์ฟเวอร์เท่านั้น หน้านี้ไม่เคยเห็น
       ══════════════════════════════════════════════════════ */
    async openHqLink() {
        if (CFStore.mode !== 'api') { showToast('การเชื่อมส่วนกลางใช้ได้เมื่อเปิดผ่านเครื่องแม่ข่ายของสาขา', 'info'); return; }
        let s;
        try { s = await CFApi.get('/api/sync/status'); }
        catch (err) { showToast(err.message || 'อ่านสถานะไม่สำเร็จ', 'error'); return; }
        const e = CFApp.esc;
        const ago = (t) => (t ? new Date(t).toLocaleString('th-TH') : 'ยังไม่เคย');
        const status = s.paired
            ? `<div class="ds-note" style="margin-bottom:12px">
                   <b>เชื่อมกับส่วนกลางแล้ว</b> · รหัสสาขา <b>${e(s.branchCode || '')}</b><br>
                   ส่วนกลาง: ${e(s.hqUrl || '')}<br>
                   ส่งข้อมูลล่าสุด: ${e(ago(s.lastPushAt))} · รับเมนูกลางล่าสุด: ${e(ago(s.lastPullAt))}<br>
                   ค้างส่ง ${CFApp.int(s.pending)} แถว${s.lastError ? `<br><span style="color:#B42318">ปัญหาล่าสุด: ${e(s.lastError)}</span>` : ''}
               </div>`
            : '<div class="ds-note" style="margin-bottom:12px">ยังไม่ได้เชื่อมกับส่วนกลาง — ขอรหัสจับคู่จากผู้ดูแลส่วนกลาง (หน้า HQ › สาขา)</div>';
        Drawer.open({
            title: 'เชื่อมต่อส่วนกลาง (HQ)', width: '500px',
            contentHtml: status + `
                <div class="ds-section-label">${s.paired ? 'จับคู่ใหม่' : 'จับคู่'}</div>
                <div class="sip-field"><label class="sip-label" for="hqUrl">ที่อยู่ส่วนกลาง</label>
                    <input class="sip-input" id="hqUrl" value="${e(s.hqUrl || '')}" placeholder="https://hq.example.com"></div>
                <div class="sip-field"><label class="sip-label" for="hqCode">รหัสจับคู่ 8 ตัว</label>
                    <input class="sip-input" id="hqCode" maxlength="8" autocomplete="off"
                           oninput="this.value=this.value.toUpperCase().replace(/[^A-Z0-9]/g,'')"></div>
                <div class="ds-note">การขายในร้านไม่ต้องพึ่งส่วนกลาง — เน็ตหลุดข้อมูลจะกองไว้แล้วส่งตามเอง</div>`,
            footerHtml: `${s.paired ? '<button class="btn btn-ghost" onclick="DashPage.hqResync()">ส่งข้อมูลทั้งหมดใหม่</button>' : ''}
                <button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>
                <button class="btn btn-primary" onclick="DashPage.hqPair()"><i data-lucide="link" class="icon-sm"></i> จับคู่</button>`,
            onOpen: () => refreshIcons(),
        });
    },
    async hqPair() {
        try {
            const r = await CFApi.post('/api/sync/pair', {
                url: document.getElementById('hqUrl').value, code: document.getElementById('hqCode').value });
            showToast(`เชื่อมเป็นสาขา ${r.branchCode} แล้ว · กำลังส่งข้อมูล ${CFApp.int(r.queued)} แถวขึ้นส่วนกลาง`, 'success', 5000);
            Drawer.close();
        } catch (err) { showToast(err.message || 'จับคู่ไม่สำเร็จ', 'error', 6000); }
    },
    async hqResync() {
        if (!confirm('ส่งข้อมูลทั้งหมดของสาขาขึ้นส่วนกลางใหม่? (ใช้เมื่อส่วนกลางข้อมูลไม่ครบ ไม่กระทบการขาย)')) return;
        try { const r = await CFApi.post('/api/sync/resync', {}); showToast(`ใส่คิวส่ง ${CFApp.int(r.queued)} แถวแล้ว`, 'success'); Drawer.close(); }
        catch (err) { showToast(err.message || 'ไม่สำเร็จ', 'error'); }
    },

    openDevices() {
        const e = CFApp.esc;
        const api = CFStore.mode === 'api';
        const rows = CFStore.all('devices').map((d) => {
            const online = d.status === 'ONLINE';
            // จับคู่ได้เฉพาะเครื่องที่รับออเดอร์/แสดงผล — เครื่องพิมพ์ไม่ได้เปิดเบราว์เซอร์
            const pairable = api && ['KIOSK', 'KDS', 'DISPLAY', 'TABLE'].includes(d.type);
            // เครื่อง Beam Bolt ผูกได้กับจุดที่รับเงิน — คีออสก์ และเครื่องเคาน์เตอร์
            const boltable = api && ['KIOSK', 'CASHIER'].includes(d.type);
            return `<tr>
                <td>
                    <div class="td-name">${e(d.name)}</div>
                    <div class="td-sub">${e(d.id)} · ${e(d.ip)}</div>
                </td>
                <td>${d.assignedStation ? CFApp.stationChip(d.assignedStation) : '<span class="text-muted">—</span>'}</td>
                <td class="cf-nowrap">${CFApp.time(d.lastSeen)}</td>
                <td><span class="status-badge ${online ? 'active' : 'danger'}">${online ? 'ออนไลน์' : 'ออฟไลน์'}</span></td>
                <td class="cf-nowrap">${pairable ? `
                    <button class="btn btn-outline btn-sm" onclick="DashPage.pairDevice('${d.id}')">
                        <i data-lucide="link" class="icon-sm"></i> จับคู่
                    </button>` : ''}
                    ${boltable ? (d.boltPaired
                        ? `<button class="btn btn-outline btn-sm" title="ผูกเครื่อง Beam Bolt แล้ว" onclick="DashPage.unpairBolt('${d.id}')">
                               <i data-lucide="credit-card" class="icon-sm"></i> Bolt: ผูกแล้ว · เลิกผูก</button>`
                        : `<button class="btn btn-outline btn-sm" onclick="DashPage.pairBolt('${d.id}')">
                               <i data-lucide="credit-card" class="icon-sm"></i> ผูกเครื่อง Bolt</button>`) : ''}
                    ${!pairable && !boltable ? '<span class="text-muted">—</span>' : ''}</td>
            </tr>`;
        }).join('');

        Drawer.open({
            title: 'อุปกรณ์ในเครือข่าย',
            width: '620px',
            contentHtml: `
                <div class="sip-banner sip-banner-info" style="margin-bottom:12px">
                    <i data-lucide="info" class="icon-sm"></i>
                    อุปกรณ์ส่งสัญญาณทุก 10–30 วินาที · ไม่ได้ยินเกิน 60 วินาทีถือว่าออฟไลน์
                </div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>อุปกรณ์</th><th>สถานี</th><th>ล่าสุด</th><th>สถานะ</th><th></th></tr></thead>
                        <tbody>${rows}</tbody>
                    </table>
                </div>`,
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    /** ผูกเครื่อง Beam Bolt — กรอกรหัส 6 หลักที่ขึ้นบนเครื่อง Bolt ตอนเข้าโหมด Pairing */
    async pairBolt(id) {
        const code = window.prompt('กรอกรหัส 6 หลักที่ขึ้นบนหน้าจอเครื่อง Beam Bolt (โหมด Pairing)');
        if (!code) return;
        try {
            await CFStore.cmd('post', '/api/devices/' + encodeURIComponent(id) + '/bolt-pair', { pairingCode: code.trim() });
            showToast('ผูกเครื่อง Bolt กับ ' + id + ' แล้ว', 'success');
            this.openDevices();
        } catch (err) { showToast(err.message || 'ผูกเครื่องไม่สำเร็จ', 'error', 5000); }
    },
    async unpairBolt(id) {
        if (!window.confirm('เลิกผูกเครื่อง Bolt จาก ' + id + '? เครื่อง Bolt จะออกจากระบบ')) return;
        try {
            await CFStore.cmd('delete', '/api/devices/' + encodeURIComponent(id) + '/bolt-pair');
            showToast('เลิกผูกเครื่อง Bolt แล้ว', 'success');
            this.openDevices();
        } catch (err) { showToast(err.message || 'เลิกผูกไม่สำเร็จ', 'error', 5000); }
    },

    /**
     * ขอรหัสจับคู่ให้อุปกรณ์หนึ่งเครื่อง (§30)
     * รหัสแสดงครั้งเดียว — ในฐานเก็บแต่ hash ย้อนดูไม่ได้ ถ้าปิดไปก่อนต้องขอใหม่
     */
    async pairDevice(id) {
        try {
            const r = await CFApi.post('/api/devices/' + encodeURIComponent(id) + '/pair-code', {});
            await Drawer.confirm({
                title: 'รหัสจับคู่ — ' + CFApp.esc(r.name),
                message: r.code,
                lines: [
                    'ไปที่เครื่อง ' + r.deviceId + ' แล้วกรอกรหัสนี้',
                    'รหัสใช้ได้ ' + r.expiresInMin + ' นาที และใช้ได้ครั้งเดียว',
                ],
                note: 'รหัสนี้แสดงครั้งเดียว — ปิดหน้าต่างนี้แล้วต้องขอใหม่',
                confirmText: 'เรียบร้อย',
            });
        } catch (err) {
            showToast(err.message || 'ขอรหัสจับคู่ไม่สำเร็จ', 'error', 4000);
        }
    },

    /* ══════════════════════════════════════════════════════
       DRAWER — ตั้งค่าเครื่องคีออสก์
       ══════════════════════════════════════════════════════ */
    openKioskSettings() {
        this._kd = Object.assign({}, CF_KIOSK_DEFAULTS, CFStore.settings());
        this._kd0 = Object.assign({}, this._kd);     // ค่าตอนเปิด — ใช้หาว่าผู้ใช้เปลี่ยนอะไรจริง
        Drawer.open({
            title: 'ตั้งค่าเครื่องคีออสก์',
            width: '580px',
            contentHtml: this.kioskSettingsHtml(),
            footerHtml: `
                <button class="btn btn-outline" onclick="Drawer.close()">ยกเลิก</button>
                <button class="btn btn-primary" onclick="DashPage.saveKioskSettings()">
                    <i data-lucide="save" class="icon-sm"></i> บันทึก
                </button>`,
            onOpen: () => {
                refreshIcons(); CFApp.applyRoleGate();
                // ช่องของคีย์ที่ส่วนกลางล็อก — ปิดไว้ให้เห็นค่าแต่แก้ไม่ได้
                this.lockedKeys().forEach((k) => {
                    ['kn-', 'kt-'].forEach((pre) => {
                        const el = document.getElementById(pre + k);
                        if (el) { el.disabled = true; el.title = 'ส่วนกลางล็อกไว้'; }
                    });
                    const bar = document.getElementById('ks-' + k);
                    if (bar) bar.querySelectorAll('button').forEach((b) => { b.disabled = true; b.title = 'ส่วนกลางล็อกไว้'; });
                });
            },
        });
    },

    /** คีย์ที่ส่วนกลางล็อกไว้ (มีเฉพาะโหมด api — โหมดเดโมไม่มี HQ) */
    lockedKeys() {
        const meta = (CFStore.db && CFStore.db.settingsMeta) || {};
        return Object.keys(meta).filter((k) => meta[k] && meta[k].locked);
    },

    kioskSettingsHtml() {
        const d = this._kd;
        const locked = this.lockedKeys().filter((k) => /^kiosk|^qrTimeout|^slipMode|^tableTag|^tableQr|^allowTableQr|^autoPrintVisitQr|^publicBaseUrl|^pay|^staticQr|^voice|^defaultLang/.test(k));
        const lockNote = locked.length ? `
            <div class="ds-note" style="margin-bottom:12px;display:flex;gap:8px;align-items:flex-start">
                <i data-lucide="lock" class="icon-sm"></i>
                <span>ส่วนกลางล็อกค่าเหล่านี้ไว้ แก้ที่สาขาไม่ได้: ${locked.map((k) =>
                    CFApp.esc((RFSettings.DEFS[k] || {}).label || k)).join(' · ')}</span>
            </div>` : '';
        const tg = (key, label, note) => `
            <div class="sip-field">
                <button type="button" class="ds-toggle ${d[key] !== false ? 'is-on' : ''}"
                        id="kt-${key}" onclick="DashPage.kToggle('${key}')">
                    <span class="ds-toggle-track"><span class="ds-toggle-knob"></span></span> ${label}
                </button>
                ${note ? `<div class="ds-note" style="margin-top:4px">${note}</div>` : ''}
            </div>`;
        const num = (key, label) => `
            <div class="sip-field">
                <label class="sip-label">${label}</label>
                <input class="sip-input" id="kn-${key}" type="number" min="5" step="5" value="${d[key]}">
            </div>`;
        // ปุ่มเลือกหนึ่งค่า (P5) — ใช้ซ้ำได้ทุกคีย์แบบ oneOf
        const seg = (key, label, opts) => `
            <div class="sip-field">
                <label class="sip-label">${label}</label>
                <div class="ds-segbar" id="ks-${key}">
                    ${opts.map(([v, l]) => `<button type="button" class="ds-seg ${d[key] === v ? 'active' : ''}"
                        data-v="${v}" onclick="DashPage.kSeg('${key}','${v}')">${l}</button>`).join('')}
                </div>
            </div>`;

        return lockNote + `
            <div class="ds-section-label">การวางจอ</div>
            <div class="sip-field">
                <label class="sip-label">แนวการติดตั้ง</label>
                <div class="ds-segbar" id="kOri">
                    <button type="button" class="ds-seg ${d.kioskOrientation !== 'LANDSCAPE' ? 'active' : ''}"
                            onclick="DashPage.kOri('PORTRAIT')">แนวตั้ง 9:16</button>
                    <button type="button" class="ds-seg ${d.kioskOrientation === 'LANDSCAPE' ? 'active' : ''}"
                            onclick="DashPage.kOri('LANDSCAPE')">แนวนอน 16:9</button>
                </div>
                <div class="ds-note" style="margin-top:6px">
                    คีออสก์ร้านอาหารส่วนใหญ่ติดตั้งแนวตั้ง — แนวนอนเหมาะกับจอที่วางบนเคาน์เตอร์
                </div>
            </div>

            <div class="sip-field">
                <label class="sip-label">ขนาดจอ (Full HD ทุกขนาด)</label>
                <div class="ds-segbar" id="kSize">
                    ${CF_KIOSK_SIZES.map((z) => `<button type="button"
                        class="ds-seg ${Math.abs((d.kioskScale || 1) - z.scale) < 0.02 ? 'active' : ''}"
                        onclick="DashPage.kScale(${z.scale})">${z.in}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin-top:6px">
                    ทุกขนาดใช้ความละเอียดเดียวกัน แต่จอเล็กกว่าทำให้พิกเซลเล็กลงในเชิงกายภาพ
                    จึงต้องขยายตัวอักษรขึ้นให้ยังกดและอ่านได้สบายจากระยะยืน
                </div>
            </div>

            ${tg('kioskFrame', 'แสดงกรอบจำลองเมื่อเปิดบนจอคอมพิวเตอร์',
                 'ปิดเมื่อใช้กับจอคีออสก์จริงที่หมุนเป็นแนวตั้งแล้ว')}

            <div class="ds-section-label">หน้าแรกของลูกค้า</div>
            <div class="sip-field">
                <label class="sip-label">รูปแบบการรับสินค้า</label>
                <div class="ds-segbar" id="kDine">
                    ${CF_DINING_MODES.map((m) => `<button type="button"
                        class="ds-seg ${CF_DINING_MODE(d) === m.v ? 'active' : ''}"
                        onclick="DashPage.kDine('${m.v}')">${m.label}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin-top:6px">
                    ร้านที่ขายกลับบ้านอย่างเดียวเลือก "กลับบ้านอย่างเดียว" ได้เลย —
                    คีออสก์จะข้ามหน้าคำถามไปที่เมนูทันที และบันทึกทุกออเดอร์เป็นกลับบ้านให้เอง
                </div>
            </div>

            <div class="sip-field">
                <label class="sip-label">ถามว่านั่งที่ไหน (กินที่ร้าน)</label>
                <div class="ds-segbar" id="kTag">
                    ${this.TAG_MODES.map((m) => `<button type="button"
                        class="ds-seg ${(d.tableTagMode || 'OFF') === m.v ? 'active' : ''}"
                        onclick="DashPage.kTag('${m.v}')">${m.label}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin-top:6px">
                    จ่ายก่อนแล้วนั่งรอ: ลูกค้ากรอกเลขโต๊ะหรือเลขป้ายตั้งโต๊ะก่อนชำระ
                    เลขจะขึ้นบนสลิปครัวและจอครัว ให้พนักงานยกอาหารไปถูกที่
                </div>
            </div>

            <div class="ds-section-label">ประสบการณ์ลูกค้า</div>
            ${tg('kioskUpsell', 'แนะนำเมนูเพิ่มก่อนชำระเงิน',
                 'แสดงครั้งเดียวต่อออเดอร์ ไม่เด้งทุกครั้งที่เพิ่มของ')}
            ${tg('kioskImages', 'แสดงรูปภาพสินค้า')}

            <div class="ds-section-label">ใบ QR ของลูกค้า (โหมดเปิดโต๊ะ)</div>
            ${tg('autoPrintVisitQr', 'พิมพ์ใบ QR ให้ลูกค้าเองตอนเปิดโต๊ะ',
                 'ใบละการเข้าร้านหนึ่งครั้ง ลูกค้าสแกนดูบิล/เรียกเก็บเงิน และยื่นที่แคชเชียร์เพื่อปิดบิล')}
            ${tg('allowTableQr', 'ให้ลูกค้าสั่งเพิ่มผ่านใบ QR',
                 'ปิดไว้ = ใบ QR ใช้ดูบิลและเรียกเก็บเงินอย่างเดียว')}
            ${tg('tableQrViaCloud', 'ใบ QR เปิดผ่านคลาวด์ส่วนกลาง (มือถือไม่ต้องต่อ Wi-Fi ร้าน)',
                 'ต้องเชื่อมต่อส่วนกลางก่อน (ภาพรวม › ส่วนกลาง) · เน็ตร้านหลุด ลูกค้าที่ไม่ได้ต่อ Wi-Fi ร้านจะเปิดใบ QR ไม่ได้ชั่วคราว')}
            <div class="sip-field">
                <label class="sip-label" for="kBaseUrl">ที่อยู่สำหรับลิงก์ใน QR (ถ้ามี)</label>
                <input class="sip-input" id="kBaseUrl" placeholder="เช่น http://suki-pos.local:8080"
                       value="${CFApp.esc(d.publicBaseUrl || '')}" oninput="DashPage._kd.publicBaseUrl=this.value.trim()">
                <div class="ds-note" style="margin-top:6px">
                    มือถือลูกค้าต้องเข้าถึงเครื่องแม่ข่ายของร้านได้ (ผ่าน Wi-Fi ลูกค้า) · เว้นว่าง = ใช้ที่อยู่ของเครื่องที่เปิดโต๊ะ
                </div>
            </div>

            <div class="ds-section-label">ช่องทางชำระเงิน</div>
            ${tg('payBeamQr', 'QR พร้อมเพย์ผ่าน Beam (ระบบยืนยันเอง ไม่ต้องตรวจสลิป)',
                 'ต้องตั้งค่าบัญชี Beam ในไฟล์ .env ของเครื่องแม่ข่ายก่อน — ดู docs/PAYMENTS-BEAM.md')}
            ${tg('payBoltCard', 'บัตร / e-wallet ที่เครื่อง Beam Bolt', 'ผูกเครื่อง Bolt กับคีออสก์/เคาน์เตอร์ที่หน้าอุปกรณ์')}
            ${tg('payStaticQr', 'QR พร้อมเพย์ของร้าน + ตรวจสลิป')}
            ${tg('staticQrOnlyWhenOffline', 'ใช้ QR ของร้านเฉพาะตอน Beam ใช้ไม่ได้ (เน็ตหลุด)')}
            ${tg('payCash', 'เงินสดที่เคาน์เตอร์')}

            <div class="ds-section-label">การชำระเงิน</div>
            <div class="sip-field">
                <label class="sip-label">พร้อมเพย์ของร้าน</label>
                <input class="sip-input" id="kPromptpay" inputmode="numeric"
                       placeholder="เบอร์โทร 10 หลัก หรือเลขประจำตัวผู้เสียภาษี 13 หลัก"
                       value="${CFApp.esc(d.promptpayId || '')}">
                <div class="ds-note" style="margin-top:6px">
                    ใช้สร้าง QR ตามยอดที่ต้องชำระ — ลูกค้าสแกนแล้วแอปธนาคารขึ้นยอดให้เอง
                    ไม่ต้องพิมพ์ยอด จึงไม่มีทางโอนผิดจำนวน · ยังไม่ตั้งค่าจะออก QR ไม่ได้
                </div>
            </div>

            <div class="sip-field">
                <label class="sip-label">ตรวจสลิปด้วยกล้องคีออสก์</label>
                <div class="ds-segbar" id="kSlip">
                    ${CF_SLIP_MODES.map((m) => `<button type="button"
                        class="ds-seg ${CF_SLIP_MODE(d) === m.v ? 'active' : ''}"
                        onclick="DashPage.kSlip('${m.v}')">${m.label}</button>`).join('')}
                </div>
                <div class="ds-note" style="margin-top:6px">
                    ลูกค้ายกหน้าจอสลิปขึ้นหน้ากล้อง ระบบอ่านยอด เวลา และเลขอ้างอิงเอง ·
                    "ผ่านแล้วส่งครัวเลย" ใช้เมื่อมั่นใจความแม่นแล้ว — สลิปที่ไม่ผ่านกฎยังส่งให้แคชเชียร์ตรวจเสมอ
                </div>
            </div>

            <div class="ds-section-label">ภาษาและเสียง</div>
            ${seg('defaultLang', 'ภาษาเริ่มต้นบนจอลูกค้า', [['th', 'ไทย'], ['en', 'English']])}
            <div class="ds-note" style="margin:-4px 0 10px">ลูกค้ากดปุ่ม English / ภาษาไทย ที่มุมจอเปลี่ยนเองได้ · กลับเป็นค่านี้เมื่อเริ่มลูกค้าคนใหม่</div>
            ${tg('voiceEnabled', 'เสียงบอกขั้นตอน', 'บทพูดและชื่อไฟล์เสียงอยู่ใน docs/VOICE_SCRIPT.md · ยังไม่มีไฟล์ใช้เสียงสังเคราะห์ของเครื่องแทน')}
            ${num('voiceVolume', 'ระดับเสียง (0–100%)')}
            ${tg('voiceFollowLang', 'เสียงพูดตามภาษาที่ลูกค้าเลือก (ปิด = พูดภาษาเริ่มต้นเสมอ)')}
            ${tg('voiceTts', 'ยังไม่มีไฟล์เสียง: ใช้เสียงสังเคราะห์ของเครื่อง')}
            ${tg('voiceInterrupt', 'กันเสียงซ้อน: เสียงใหม่ตัดเสียงเก่าทันที (ปิด = รอเสียงเก่าจบก่อน)')}
            ${seg('voiceCallLangs', 'ภาษาเรียกคิวบนจอแสดงคิว', [['TH', 'ไทย'], ['TH_EN', 'ไทย + อังกฤษ'], ['EN', 'English']])}

            <div class="ds-section-label">เวลา</div>
            ${num('kioskIdleSec', 'กลับหน้าแรกเมื่อไม่มีการใช้งาน (วินาที)')}
            ${num('kioskDoneSec', 'ปิดหน้าสรุปออเดอร์อัตโนมัติ (วินาที)')}
            ${num('qrTimeoutSec', 'หมดเวลาสแกน QR (วินาที)')}
            ${num('kioskOfflineWaitSec', 'เน็ตหลุดตอนกดชำระ: รอส่งออเดอร์นานสุด (วินาที)')}

            <div class="ds-note" style="margin-top:14px">
                <i data-lucide="info" class="icon-sm"></i>
                บันทึกแล้วเครื่องคีออสก์ที่เปิดอยู่จะปรับตามเองภายในไม่กี่วินาที ไม่ต้องรีเฟรช
            </div>`;
    },

    kSeg(key, v) {
        this._kd[key] = v;
        document.querySelectorAll('#ks-' + key + ' .ds-seg').forEach((b) => b.classList.toggle('active', b.dataset.v === v));
    },
    kToggle(key) {
        this._kd[key] = this._kd[key] === false;
        document.getElementById('kt-' + key).classList.toggle('is-on', this._kd[key] !== false);
    },
    kOri(v) {
        this._kd.kioskOrientation = v;
        document.querySelectorAll('#kOri .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', ['PORTRAIT', 'LANDSCAPE'][i] === v);
        });
    },
    kScale(v) {
        this._kd.kioskScale = v;
        document.querySelectorAll('#kSize .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', Math.abs(CF_KIOSK_SIZES[i].scale - v) < 0.02);
        });
    },
    kSlip(v) {
        this._kd.slipMode = v;
        document.querySelectorAll('#kSlip .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', CF_SLIP_MODES[i].v === v);
        });
    },
    TAG_MODES: [
        { v: 'OFF',      label: 'ไม่ถาม (รับที่เคาน์เตอร์)' },
        { v: 'TABLE_NO', label: 'เลขโต๊ะ' },
        { v: 'TAG_NO',   label: 'เลขป้ายตั้งโต๊ะ' },
    ],
    kTag(v) {
        this._kd.tableTagMode = v;
        document.querySelectorAll('#kTag .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', this.TAG_MODES[i].v === v);
        });
    },

    kDine(v) {
        this._kd.kioskDiningMode = v;
        delete this._kd.kioskDiningStep;    // คีย์รุ่นก่อน ปล่อยค้างไว้จะขัดกับค่าใหม่
        document.querySelectorAll('#kDine .ds-seg').forEach((b, i) => {
            b.classList.toggle('active', CF_DINING_MODES[i].v === v);
        });
    },

    saveKioskSettings() {
        const d = this._kd;
        ['kioskIdleSec', 'kioskDoneSec', 'qrTimeoutSec', 'kioskOfflineWaitSec'].forEach((k) => {
            const el = document.getElementById('kn-' + k);
            if (el) { const n = parseInt(el.value, 10); if (!isNaN(n) && n > 0) d[k] = n; }
        });
        const vol = document.getElementById('kn-voiceVolume');
        if (vol) { const n = parseInt(vol.value, 10); if (!isNaN(n)) d.voiceVolume = Math.max(0, Math.min(100, n)); }
        // ฐานข้อมูลที่เปิดค้างมาจากรุ่นก่อนอาจมี kioskDiningStep อยู่ — ลบทิ้งทั้งสองที่
        // ไม่งั้นค่าเก่ายังนั่งอยู่ในฐานข้อมูลและไปโผล่ในตัวแปลงค่าเวลาคีย์ใหม่หาย
        d.kioskDiningMode = CF_DINING_MODE(d);
        delete d.kioskDiningStep;

        const pp = document.getElementById('kPromptpay');
        if (pp) {
            const v = pp.value.replace(/[^0-9]/g, '');
            if (v && v.length !== 10 && v.length !== 13) {
                showToast('พร้อมเพย์ต้องเป็นเบอร์โทร 10 หลัก หรือเลขผู้เสียภาษี 13 หลัก', 'error', 4000);
                pp.focus();
                return;
            }
            d.promptpayId = v;
        }

        if (CFStore.mode === 'api') {
            // ส่งเฉพาะคีย์ของคีออสก์ ไม่เหวี่ยง settings ทั้งก้อนกลับไป
            // ไม่งั้นค่าที่คนอื่นเพิ่งแก้จากอีกเครื่องจะถูกทับด้วยค่าเก่าที่เราโหลดมาตอนเปิด drawer
            const keys = Object.keys(CF_KIOSK_DEFAULTS)
                .concat(['kioskDiningMode', 'tableTagMode', 'qrTimeoutSec', 'promptpayId', 'slipMode',
                         'autoPrintVisitQr', 'allowTableQr', 'publicBaseUrl', 'tableQrViaCloud',
                         'payBeamQr', 'payBoltCard', 'payStaticQr', 'staticQrOnlyWhenOffline', 'payCash',
                         'defaultLang', 'voiceEnabled', 'voiceVolume', 'voiceFollowLang', 'voiceTts',
                         'voiceInterrupt', 'voiceCallLangs']);
            const locked = new Set(this.lockedKeys());
            const patch = {};
            // ส่งเฉพาะคีย์ที่เปลี่ยนจริง — ถ้าส่งทั้งฟอร์ม ค่าที่ไม่ได้แตะจะถูกตรึงไว้ที่ชั้นสาขา
            // แล้ววันที่ส่วนกลางเปลี่ยนค่าเริ่มต้น สาขานี้จะไม่ได้ค่าใหม่โดยไม่มีใครรู้ตัว
            const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
            keys.forEach((k) => {
                if (d[k] !== undefined && !locked.has(k) && !same(d[k], this._kd0[k])) patch[k] = d[k];
            });
            if (!Object.keys(patch).length) { Drawer.close(); showToast('ไม่มีอะไรเปลี่ยน', 'info'); return; }
            CFStore.cmd('patch', '/api/settings', patch)
                .then(() => {
                    Drawer.close();
                    showToast('บันทึกการตั้งค่าคีออสก์แล้ว', 'success');
                })
                .catch((err) => showToast(err.message || 'บันทึกไม่สำเร็จ', 'error', 4000));
            return;
        }

        CFStore.mutate((db) => {
            Object.assign(db.settings, d);
            delete db.settings.kioskDiningStep;
        }, 'settings:kiosk');
        Drawer.close();
        showToast('บันทึกการตั้งค่าคีออสก์แล้ว', 'success');
    },

    /* ══════════════════════════════════════════════════════
       DRAWER — ผู้ใช้และสิทธิ์ (§29)
       ══════════════════════════════════════════════════════ */
    openUsers() {
        const e = CFApp.esc;
        const keys = [
            ['MENU_EDIT', 'เมนู'], ['PRICE_EDIT', 'ราคา'], ['PAY_RECEIVE', 'รับชำระ'],
            ['PAY_OVERRIDE', 'ยืนยันแทน'], ['KITCHEN', 'ครัว'], ['REPORT', 'รายงาน'],
            ['SHIFT_CLOSE', 'ปิดรอบ'], ['USER_MANAGE', 'ผู้ใช้'],
        ];
        const mark = (v) => v === true ? '<span style="color:var(--status-success)">✓</span>'
                          : v === 'LIMITED' ? '<span class="sip-chip sip-chip-amber">จำกัด</span>'
                          : '<span class="text-light">—</span>';

        const users = CFStore.all('users').map((u) => `<tr>
                <td><div class="td-name">${e(u.name)}</div><div class="td-sub">${e(u.username)}</div></td>
                <td><span class="sip-chip sip-chip-muted">${e(CF_ROLE_LABEL[u.role])}</span></td>
                <td>${u.overrideLimit == null ? 'ไม่จำกัด' : CFApp.baht(u.overrideLimit)}</td>
            </tr>`).join('');

        const matrix = Object.keys(CF_PERMS).map((role) => `<tr>
                <td class="l">${e(CF_ROLE_LABEL[role])}</td>
                ${keys.map(([k]) => `<td class="c">${mark(CF_PERMS[role][k])}</td>`).join('')}
            </tr>`).join('');

        Drawer.open({
            title: 'ผู้ใช้และสิทธิ์',
            width: '720px',
            contentHtml: `
                <div class="ds-section-label">บัญชีผู้ใช้</div>
                <div class="table-responsive">
                    <table class="data-table compact">
                        <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>เพดานยืนยันแทน</th></tr></thead>
                        <tbody>${users}</tbody>
                    </table>
                </div>

                <div class="ds-section-label" style="margin-top:18px">ตารางสิทธิ์ตามบทบาท</div>
                <div class="table-responsive">
                    <table class="ds-table-grid">
                        <tr><th class="l">บทบาท</th>${keys.map(([, l]) => `<th>${l}</th>`).join('')}</tr>
                        ${matrix}
                    </table>
                </div>
                <div class="ds-warn">
                    <i data-lucide="shield-alert" class="icon-sm"></i>
                    ตารางนี้บังคับใช้ที่หน้าจอเท่านั้น — ระบบจริงต้องตรวจสิทธิ์ซ้ำที่เซิร์ฟเวอร์
                </div>`,
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    boot() {
        CFApp.boot({ page: 'dashboard' });
        this.render();
        CFStore.subscribe(() => this.render());

        // เปิด sub-view จาก query param ของเมนูตั้งค่า
        const q = new URLSearchParams(location.search);
        if (q.get('devices') === '1') setTimeout(() => this.openDevices(), 250);
        if (q.get('users') === '1')   setTimeout(() => this.openUsers(), 250);
        if (q.get('kiosk') === '1')   setTimeout(() => this.openKioskSettings(), 250);
        if (q.get('hq') === '1')      setTimeout(() => this.openHqLink(), 250);
    },
};

window.DashPage = DashPage;
CFBoot.ready(() => DashPage.boot());
