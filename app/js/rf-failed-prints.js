/**
 * ResFlow — งานที่พิมพ์ไม่ออก (§19) · ใช้ร่วมกันระหว่างหน้าภาพรวมกับหน้าแคชเชียร์
 *   RFFailedPrints.open()     รายการที่ค้าง — พิมพ์ซ้ำ / ย้ายเครื่อง / ไม่ต้องพิมพ์
 *   RFFailedPrints.watch(id)  แถบเตือนในกล่อง id (หน้าแคชเชียร์) — สลิปครัวไม่ออกต้องมีคนรู้
 */
const RFFailedPrints = {
    DOC_LABEL: { KITCHEN_SLIP: 'สลิปครัว', RECEIPT: 'ใบเสร็จ', PAYMENT_TICKET: 'บัตรคิว',
                 CLOSING: 'ใบสรุปปิดรอบ', VISIT_QR: 'ใบ QR ประจำโต๊ะ' },
    _banner: null,

    async jobs() {
        try { return (await CFApi.get('/api/print/queue')).failed || []; }
        catch (err) { return []; }
    },

    html(jobs) {
        const e = CFApp.esc;
        if (!jobs.length) return '<div class="ds-note">ไม่มีงานที่พิมพ์ไม่ออก</div>';
        const printers = CFStore.all('devices').filter((d) => d.type === 'PRINTER' && d.active !== false && !d.kioskId);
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
                    <button class="btn btn-primary btn-sm" onclick="RFFailedPrints.retry('${e(j.id)}')">
                        <i data-lucide="printer" class="icon-sm"></i> พิมพ์ซ้ำ</button>
                    <button class="btn btn-outline btn-sm" onclick="RFFailedPrints.dismiss('${e(j.id)}')">ไม่ต้องพิมพ์</button>
                </div>
            </div>`).join('');
    },

    async open() {
        const jobs = await this.jobs();
        Drawer.open({
            title: 'งานที่พิมพ์ไม่ออก (' + jobs.length + ')',
            width: '580px',
            contentHtml: `
                <div class="ds-note" style="margin-bottom:12px">
                    เช็กเครื่องพิมพ์ก่อน: กระดาษหมด · ฝาเปิด · สายหลุด · ไฟไม่เข้า แล้วกด "พิมพ์ซ้ำ"
                    · เครื่องเดิมยังใช้ไม่ได้ เลือกเครื่องอื่นในช่องด้านซ้ายก่อนกด
                </div>
                <div id="failedList">${this.html(jobs)}</div>`,
            footerHtml: '<button class="btn btn-outline" onclick="Drawer.close()">ปิด</button>',
            onOpen: () => refreshIcons(),
        });
    },

    async refresh() {
        const jobs = await this.jobs();
        const list = document.getElementById('failedList');
        if (list) { list.innerHTML = this.html(jobs); refreshIcons(); }
        this._drawBanner(jobs.length);
    },

    async retry(id) {
        const sel = document.getElementById('fjTo-' + id);
        try {
            await CFApi.post('/api/print/jobs/' + encodeURIComponent(id) + '/retry', { deviceId: sel ? sel.value : null });
            showToast('ส่งไปพิมพ์ใหม่แล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'สั่งพิมพ์ซ้ำไม่สำเร็จ', 'error', 4000);
        }
        this.refresh();
    },

    async dismiss(id) {
        try {
            await CFApi.post('/api/print/jobs/' + encodeURIComponent(id) + '/dismiss', {});
            showToast('นำออกจากรายการแล้ว', 'success');
        } catch (err) {
            showToast(err.message || 'ทำรายการไม่สำเร็จ', 'error', 4000);
        }
        this.refresh();
    },

    watch(id) {
        if (this._banner) return;
        this._banner = id;
        const check = async () => this._drawBanner((await this.jobs()).length);
        check();
        setInterval(check, 15000);
    },

    _drawBanner(n) {
        const el = this._banner && document.getElementById(this._banner);
        if (!el) return;
        el.hidden = !n;
        if (!n) return;
        el.innerHTML = `<div class="sip-banner sip-banner-danger" style="display:flex;align-items:center;gap:10px;margin-bottom:12px">
            <i data-lucide="printer" class="icon-sm"></i>
            <span style="flex:1">เครื่องพิมพ์พิมพ์ไม่ออก <strong>${n}</strong> ใบ</span>
            <button class="btn btn-outline btn-sm" onclick="RFFailedPrints.open()">ดูและพิมพ์ซ้ำ</button>
        </div>`;
        refreshIcons();
    },
};

window.RFFailedPrints = RFFailedPrints;
