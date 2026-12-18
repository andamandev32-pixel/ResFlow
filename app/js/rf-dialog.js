/**
 * ResFlow — กล่องถามเหตุผล (dialog)
 * ------------------------------------------------------------
 * แทน window.prompt · ใช้สไตล์จาก css/rf-dialog.css (ไม่แตะ design-system-2)
 *   const text = await RFDialog.reason({ title, message, chips: ['…'], confirmText });
 *   → string (ตัดช่องว่างแล้ว ไม่ว่าง) หรือ null ถ้ากดยกเลิก/Esc/คลิกพื้นหลัง
 * ช่องบรรทัดเดียว (เช่น รหัสจับคู่): { single: true, inputmode: 'numeric', maxlength: 6 }
 */
const RFDialog = {
    reason(opts = {}) {
        const esc = (s) => String(s == null ? '' : s)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
        const chips = (opts.chips || []).filter(Boolean);
        const root = document.createElement('div');
        root.className = 'rf-dlg-root';
        root.innerHTML = `
            <div class="rf-dlg-overlay"></div>
            <div class="rf-dlg" role="dialog" aria-modal="true" aria-labelledby="rfDlgTitle">
                <div class="rf-dlg-head">
                    <div class="rf-dlg-title" id="rfDlgTitle">${esc(opts.title || 'ระบุเหตุผล')}</div>
                    ${opts.message ? `<div class="rf-dlg-msg">${esc(opts.message)}</div>` : ''}
                </div>
                <div class="rf-dlg-body">
                    ${chips.length ? `<div class="rf-dlg-chips">${chips.map((c) =>
                        `<button type="button" class="rf-dlg-chip" data-chip="${esc(c)}">${esc(c)}</button>`).join('')}</div>` : ''}
                    <label class="sip-label" for="rfDlgText">${esc(opts.label || 'เหตุผล (ต้องระบุ)')}</label>
                    ${opts.single
                        ? `<input class="sip-input rf-dlg-line" id="rfDlgText" autocomplete="off" maxlength="${Number(opts.maxlength) || 200}"
                                  ${opts.inputmode ? `inputmode="${esc(opts.inputmode)}"` : ''}
                                  value="${esc(opts.value || '')}" placeholder="${esc(opts.placeholder || '')}">`
                        : `<textarea class="sip-input rf-dlg-text" id="rfDlgText" rows="3" maxlength="200"
                                  placeholder="${esc(opts.placeholder || 'พิมพ์เหตุผลสั้น ๆ')}"></textarea>`}
                </div>
                <div class="rf-dlg-foot">
                    <button type="button" class="btn btn-outline" data-act="cancel">${esc(opts.cancelText || 'ไม่ยกเลิก')}</button>
                    <button type="button" class="btn btn-primary" data-act="ok" disabled>${esc(opts.confirmText || 'ยืนยัน')}</button>
                </div>
            </div>`;
        document.body.appendChild(root);
        const text = root.querySelector('#rfDlgText');
        const ok = root.querySelector('[data-act="ok"]');
        const prevFocus = document.activeElement;

        return new Promise((resolve) => {
            let done = false;
            const finish = (val) => {
                if (done) return;
                done = true;
                document.removeEventListener('keydown', onKey, true);
                root.remove();
                if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* ไม่เป็นไร */ }
                resolve(val);
            };
            // allowEmpty: ช่องว่างก็บันทึกได้ (เช่น ล้างชื่อลูกค้า) — คืน '' ส่วนยกเลิกยังคืน null
            const submit = () => { const v = text.value.trim(); if (v || opts.allowEmpty) finish(v); };
            const sync = () => { ok.disabled = !opts.allowEmpty && !text.value.trim(); };
            const onKey = (e) => {
                if (e.key === 'Escape') { e.stopPropagation(); finish(null); }
                else if (e.key === 'Enter' && !e.shiftKey) { e.stopPropagation(); e.preventDefault(); submit(); }
            };
            text.addEventListener('input', sync);
            root.addEventListener('click', (e) => {
                const chip = e.target.closest('[data-chip]');
                if (chip) { text.value = chip.dataset.chip; sync(); text.focus(); return; }
                const act = e.target.closest('[data-act]');
                if (act) { act.dataset.act === 'ok' ? submit() : finish(null); return; }
                if (e.target.classList.contains('rf-dlg-overlay')) finish(null);
            });
            // capture: กัน Esc/Enter ไปถึง drawer ข้างล่าง
            document.addEventListener('keydown', onKey, true);
            if (opts.allowEmpty) ok.disabled = false;
            setTimeout(() => text.focus(), 0);
        });
    },
};
window.RFDialog = RFDialog;
