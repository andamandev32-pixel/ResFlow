"""Kiosk Voice Kit: หน้าต่างสร้างไฟล์เสียงพูดภาษาไทยสำหรับตู้ชำระเงิน"""
import asyncio
import os
import queue
import threading
import tkinter as tk
import tkinter.font as tkfont
from pathlib import Path
from tkinter import filedialog, messagebox, ttk

import voice_core as core

BG = '#F5F5F5'
CARD = '#FFFFFF'
LINE = '#DFDFDF'
TEXT = '#111111'
TEXT2 = '#444444'
TEXT3 = '#666666'
GREEN = '#06C755'
GREEN_HOVER = '#05B04B'
GREEN_TEXT = '#058739'
BLUE_TEXT = '#1E5BC6'
RED_TEXT = '#C62828'
GREY_HOVER = '#EDEDED'

STATUS_WAIT = 'รอสร้าง'
STATUS_DONE = 'มีไฟล์แล้ว'
STATUS_RUN = 'กำลังสร้าง'
STATUS_FAIL = 'ไม่สำเร็จ'


def pick_font():
    families = set(tkfont.families())
    for name in ('Anuphan', 'Leelawadee UI', 'Tahoma'):
        if name in families:
            return name
    return 'TkDefaultFont'


class FlatButton(tk.Label):
    """ปุ่มแบน: hover เปลี่ยนแค่สี ไม่ยกหรือขยาย"""

    def __init__(self, master, text, command, primary=False, font=None):
        self.bg = GREEN if primary else CARD
        self.hover = GREEN_HOVER if primary else GREY_HOVER
        super().__init__(master, text=text, bg=self.bg, fg=TEXT, font=font, padx=14, pady=6,
                         cursor='hand2', highlightthickness=0 if primary else 1,
                         highlightbackground=LINE)
        self.command = command
        self.enabled = True
        self.bind('<Enter>', lambda e: self.enabled and self.config(bg=self.hover))
        self.bind('<Leave>', lambda e: self.config(bg=self.bg if self.enabled else LINE))
        self.bind('<Button-1>', lambda e: self.enabled and self.command())

    def set_enabled(self, on):
        self.enabled = on
        self.config(bg=self.bg if on else LINE, fg=TEXT if on else TEXT3,
                    cursor='hand2' if on else 'arrow')


class App:
    def __init__(self, root):
        self.root = root
        self.settings = core.load_settings()
        self.events = queue.Queue()
        self.busy = False

        family = pick_font()
        self.f_body = (family, 11)
        self.f_small = (family, 10)
        self.f_bold = (family, 11, 'bold')
        self.f_title = (family, 16, 'bold')

        root.title('Kiosk Voice Kit')
        root.configure(bg=BG)
        root.geometry('1100x760')
        root.minsize(820, 600)
        self._style()
        self._build()
        self._load_rows()
        root.after(100, self._drain_events)
        root.protocol('WM_DELETE_WINDOW', self._on_close)

    # ---------- หน้าตา ----------
    def _style(self):
        s = ttk.Style()
        s.theme_use('clam')
        s.configure('Treeview', background=CARD, fieldbackground=CARD, foreground=TEXT,
                    font=self.f_body, rowheight=30, borderwidth=0)
        s.configure('Treeview.Heading', background=BG, foreground=TEXT2, font=self.f_bold,
                    relief='flat', borderwidth=0)
        s.map('Treeview', background=[('selected', '#E6F0FD')], foreground=[('selected', TEXT)])
        s.map('Treeview.Heading', background=[('active', GREY_HOVER)])
        s.configure('TCombobox', fieldbackground=CARD, background=CARD, arrowsize=14,
                    bordercolor=LINE, lightcolor=CARD, darkcolor=CARD)
        s.map('TCombobox', fieldbackground=[('readonly', CARD)], background=[('readonly', CARD)],
              selectbackground=[('readonly', CARD)], selectforeground=[('readonly', TEXT)])
        s.configure('Horizontal.TProgressbar', troughcolor=LINE, background=GREEN,
                    bordercolor=LINE, lightcolor=GREEN, darkcolor=GREEN)

    def _card(self, parent, title):
        outer = tk.Frame(parent, bg=CARD, highlightthickness=1, highlightbackground=LINE)
        tk.Label(outer, text=title, bg=CARD, fg=TEXT, font=self.f_bold).pack(anchor='w', padx=16, pady=(12, 6))
        body = tk.Frame(outer, bg=CARD)
        body.pack(fill='both', expand=True, padx=16, pady=(0, 14))
        return outer, body

    def _entry(self, parent, var, width=None):
        e = tk.Entry(parent, textvariable=var, font=self.f_body, bg=CARD, fg=TEXT, relief='flat',
                     highlightthickness=1, highlightbackground=LINE, highlightcolor=BLUE_TEXT,
                     insertbackground=TEXT)
        if width:
            e.config(width=width)
        return e

    def _build(self):
        wrap = tk.Frame(self.root, bg=BG)
        wrap.pack(fill='both', expand=True, padx=20, pady=16)

        head = tk.Frame(wrap, bg=BG)
        head.pack(fill='x', pady=(0, 12))
        tk.Label(head, text='สร้างเสียงพูดตู้ชำระเงิน', bg=BG, fg=TEXT, font=self.f_title).pack(anchor='w')
        tk.Label(head, text='AndamanTech Smart Operations', bg=BG, fg=TEXT3, font=self.f_small).pack(anchor='w')

        # ที่เก็บไฟล์ + เสียง
        top = tk.Frame(wrap, bg=BG)
        top.pack(fill='x')
        top.columnconfigure(0, weight=3)
        top.columnconfigure(1, weight=2)

        c1, b1 = self._card(top, 'ที่เก็บไฟล์เสียง')
        c1.grid(row=0, column=0, sticky='nsew', padx=(0, 8))
        self.v_dir = tk.StringVar(value=self.settings['output_dir'])
        self.v_dir.trace_add('write', lambda *a: self._refresh_status())
        row = tk.Frame(b1, bg=CARD)
        row.pack(fill='x')
        self._entry(row, self.v_dir).pack(side='left', fill='x', expand=True, ipady=5)
        FlatButton(row, 'เลือกโฟลเดอร์', self._choose_dir, font=self.f_body).pack(side='left', padx=(8, 0))
        FlatButton(row, 'เปิดโฟลเดอร์', self._open_dir, font=self.f_body).pack(side='left', padx=(8, 0))
        tk.Label(b1, text='ไฟล์ MP3 ทุกไฟล์จะถูกบันทึกในโฟลเดอร์นี้ ตั้งชื่อตามคอลัมน์ชื่อไฟล์',
                 bg=CARD, fg=TEXT3, font=self.f_small).pack(anchor='w', pady=(8, 0))

        c2, b2 = self._card(top, 'เสียงพูด (ใช้กับแถวประเภทเสียงพูด)')
        c2.grid(row=0, column=1, sticky='nsew')
        tk.Label(b2, text='ผู้พูด', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=0, sticky='w')
        self.v_voice = tk.StringVar(value=core.VOICES.get(self.settings['voice'], list(core.VOICES.values())[0]))
        cb = ttk.Combobox(b2, textvariable=self.v_voice, values=list(core.VOICES.values()),
                          state='readonly', font=self.f_body, width=15)
        cb.grid(row=1, column=0, sticky='w', pady=(2, 0))
        tk.Label(b2, text='ความเร็ว (%)', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=1, sticky='w', padx=(16, 0))
        self.v_rate = tk.IntVar(value=int(self.settings.get('rate', -15)))
        tk.Spinbox(b2, from_=-50, to=50, textvariable=self.v_rate, width=6, font=self.f_body,
                   relief='flat', highlightthickness=1, highlightbackground=LINE,
                   buttonbackground=CARD).grid(row=1, column=1, sticky='w', padx=(16, 0), pady=(2, 0), ipady=3)
        tk.Label(b2, text='ค่าลบ = พูดช้าลง', bg=CARD, fg=TEXT3, font=self.f_small).grid(row=2, column=1, sticky='w', padx=(16, 0))
        tk.Label(b2, text='ระดับเสียง (Hz)', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=2, sticky='w', padx=(16, 0))
        self.v_pitch = tk.IntVar(value=int(self.settings.get('pitch', -4)))
        tk.Spinbox(b2, from_=-30, to=30, textvariable=self.v_pitch, width=6, font=self.f_body,
                   relief='flat', highlightthickness=1, highlightbackground=LINE,
                   buttonbackground=CARD).grid(row=1, column=2, sticky='w', padx=(16, 0), pady=(2, 0), ipady=3)
        tk.Label(b2, text='ค่าลบ = ทุ้ม นุ่มขึ้น', bg=CARD, fg=TEXT3, font=self.f_small).grid(row=2, column=2, sticky='w', padx=(16, 0))

        # รายการข้อความ
        c3, b3 = self._card(wrap, 'ข้อความที่จะพูด')
        tbl = tk.Frame(b3, bg=CARD, highlightthickness=1, highlightbackground=LINE)
        tbl.pack(fill='both', expand=True)
        self.tree = ttk.Treeview(tbl, columns=('name', 'kind', 'text', 'status'), show='headings', selectmode='extended', height=8)
        self.tree.heading('name', text='ชื่อไฟล์ MP3')
        self.tree.heading('kind', text='ประเภท')
        self.tree.heading('text', text='ข้อความเสียง')
        self.tree.heading('status', text='สถานะ')
        self.tree.column('name', width=230, stretch=False)
        self.tree.column('kind', width=150, stretch=False)
        self.tree.column('text', width=420)
        self.tree.column('status', width=110, stretch=False)
        self.tree.tag_configure('done', foreground=GREEN_TEXT)
        self.tree.tag_configure('fail', foreground=RED_TEXT)
        self.tree.tag_configure('run', foreground=BLUE_TEXT)
        self.tree.tag_configure('wait', foreground=TEXT3)
        sb = ttk.Scrollbar(tbl, orient='vertical', command=self.tree.yview)
        self.tree.configure(yscrollcommand=sb.set)
        self.tree.pack(side='left', fill='both', expand=True)
        sb.pack(side='right', fill='y')
        self.tree.bind('<<TreeviewSelect>>', self._on_select)
        self.tree.bind('<Double-1>', lambda e: self._play())

        edit = tk.Frame(b3, bg=CARD)
        edit.pack(fill='x', pady=(10, 0))
        tk.Label(edit, text='ชื่อไฟล์', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=0, sticky='w')
        tk.Label(edit, text='ประเภท', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=1, sticky='w', padx=(8, 0))
        tk.Label(edit, text='ข้อความ (แถว Beep ใช้เป็นคำอธิบาย)', bg=CARD, fg=TEXT2, font=self.f_small).grid(row=0, column=2, sticky='w', padx=(8, 0))
        self.v_name = tk.StringVar()
        self.v_kind = tk.StringVar(value=core.KINDS['speech'])
        self.v_text = tk.StringVar()
        self._entry(edit, self.v_name, width=22).grid(row=1, column=0, sticky='w', ipady=5)
        ttk.Combobox(edit, textvariable=self.v_kind, values=list(core.KINDS.values()), state='readonly',
                     font=self.f_body, width=15).grid(row=1, column=1, sticky='w', padx=(8, 0), ipady=2)
        self._entry(edit, self.v_text).grid(row=1, column=2, sticky='ew', padx=(8, 0), ipady=5)
        edit.columnconfigure(2, weight=1)
        btns = tk.Frame(edit, bg=CARD)
        btns.grid(row=1, column=3, padx=(8, 0))
        FlatButton(btns, 'บันทึกแก้ไข', self._update_row, font=self.f_body).pack(side='left')
        FlatButton(btns, 'เพิ่มข้อความ', self._add_row, font=self.f_body).pack(side='left', padx=(8, 0))
        FlatButton(btns, 'ลบ', self._delete_rows, font=self.f_body).pack(side='left', padx=(8, 0))

        # แถบล่าง
        bar = tk.Frame(wrap, bg=BG)
        self.v_status = tk.StringVar(value='พร้อมใช้งาน ต้องต่ออินเทอร์เน็ตขณะสร้างเสียงพูด')
        tk.Label(wrap, textvariable=self.v_status, bg=BG, fg=TEXT2, font=self.f_small,
                 anchor='w').pack(side='bottom', fill='x', pady=(8, 0))
        bar.pack(side='bottom', fill='x', pady=(12, 0))
        self.btn_all = FlatButton(bar, 'สร้างไฟล์เสียงทั้งหมด', lambda: self._generate(all_rows=True),
                                  primary=True, font=self.f_bold)
        self.btn_all.pack(side='left')
        self.btn_sel = FlatButton(bar, 'สร้างเฉพาะที่เลือก', lambda: self._generate(all_rows=False), font=self.f_body)
        self.btn_sel.pack(side='left', padx=(8, 0))
        FlatButton(bar, 'ฟังไฟล์ที่เลือก', self._play, font=self.f_body).pack(side='left', padx=(8, 0))
        FlatButton(bar, 'บันทึกการตั้งค่า', self._save, font=self.f_body).pack(side='left', padx=(8, 0))
        self.progress = ttk.Progressbar(bar, mode='determinate', length=180)
        self.progress.pack(side='right')
        c3.pack(fill='both', expand=True, pady=(12, 0))

    # ---------- ข้อมูล ----------
    def _load_rows(self):
        for name, kind, text in self.settings['messages']:
            self.tree.insert('', 'end', values=(f'{name}.mp3', core.KINDS[kind], text, STATUS_WAIT))
        self._refresh_status()

    def _row(self, iid):
        name, kind_label, text = self.tree.item(iid, 'values')[:3]
        return core.safe_name(name), self._kind_id(kind_label), text

    def _rows(self):
        return [(iid, *self._row(iid)) for iid in self.tree.get_children()]

    @staticmethod
    def _kind_id(label):
        return next((k for k, v in core.KINDS.items() if v == label), 'speech')

    def _file_for(self, name):
        return Path(self.v_dir.get().strip()) / f'{core.safe_name(name)}.mp3'

    def _set_status(self, iid, status, tag):
        vals = self.tree.item(iid, 'values')[:3]
        self.tree.item(iid, values=(*vals, status), tags=(tag,))

    def _refresh_status(self):
        if self.busy:
            return
        for iid, name, _, _ in self._rows():
            f = self._file_for(name)
            if f.exists() and f.stat().st_size > 0:
                self._set_status(iid, STATUS_DONE, 'done')
            else:
                self._set_status(iid, STATUS_WAIT, 'wait')

    def _collect(self):
        return {
            'output_dir': self.v_dir.get().strip(),
            'voice': self._voice_id(),
            'rate': self._rate(),
            'pitch': self._pitch(),
            'messages': [[n, k, t] for _, n, k, t in self._rows()],
        }

    def _voice_id(self):
        label = self.v_voice.get()
        return next((k for k, v in core.VOICES.items() if v == label), 'th-TH-PremwadeeNeural')

    def _pitch(self):
        try:
            return max(-30, min(30, int(self.v_pitch.get())))
        except (tk.TclError, ValueError):
            return 0

    def _rate(self):
        try:
            return max(-50, min(50, int(self.v_rate.get())))
        except (tk.TclError, ValueError):
            return 0

    # ---------- การกระทำ ----------
    def _choose_dir(self):
        d = filedialog.askdirectory(initialdir=self.v_dir.get() or str(core.KIT_DIR), title='เลือกโฟลเดอร์เก็บไฟล์เสียง')
        if d:
            self.v_dir.set(os.path.normpath(d))
            self._save(quiet=True)

    def _open_dir(self):
        d = Path(self.v_dir.get().strip())
        d.mkdir(parents=True, exist_ok=True)
        os.startfile(d)

    def _on_select(self, _e=None):
        sel = self.tree.selection()
        if sel:
            name, kind_label, text = self.tree.item(sel[0], 'values')[:3]
            self.v_name.set(name)
            self.v_kind.set(kind_label)
            self.v_text.set(text)

    def _update_row(self):
        sel = self.tree.selection()
        if not sel:
            self.v_status.set('เลือกแถวที่จะแก้ก่อน')
            return
        name, text = core.safe_name(self.v_name.get()), self.v_text.get().strip()
        if not text and self._kind_id(self.v_kind.get()) == 'speech':
            self.v_status.set('ใส่ข้อความก่อนบันทึก')
            return
        self.tree.item(sel[0], values=(f'{name}.mp3', self.v_kind.get(), text, STATUS_WAIT), tags=('wait',))
        self._save(quiet=True)
        self.v_status.set(f'แก้ {name} แล้ว กดสร้างเพื่อทำไฟล์เสียงใหม่')

    def _add_row(self):
        text = self.v_text.get().strip()
        if not text and self._kind_id(self.v_kind.get()) == 'speech':
            self.v_status.set('ใส่ข้อความก่อนเพิ่ม')
            return
        name = core.safe_name(self.v_name.get() or f'{len(self._rows()) + 1:02d}_voice')
        if any(n == name for _, n, _, _ in self._rows()):
            self.v_status.set(f'มีชื่อไฟล์ {name}.mp3 อยู่แล้ว ตั้งชื่อใหม่')
            return
        iid = self.tree.insert('', 'end', values=(f'{name}.mp3', self.v_kind.get(), text, STATUS_WAIT), tags=('wait',))
        self.tree.selection_set(iid)
        self.tree.see(iid)
        self._save(quiet=True)

    def _delete_rows(self):
        sel = self.tree.selection()
        if sel and messagebox.askyesno('ลบข้อความ', f'ลบ {len(sel)} รายการออกจากรายการ\n(ไฟล์เสียงที่สร้างแล้วยังอยู่)'):
            for iid in sel:
                self.tree.delete(iid)
            self._save(quiet=True)

    def _play(self):
        sel = self.tree.selection()
        if not sel:
            self.v_status.set('เลือกแถวที่จะฟังก่อน')
            return
        f = self._file_for(self.tree.item(sel[0], 'values')[0])
        if f.exists() and f.stat().st_size > 0:
            os.startfile(f)
        else:
            self.v_status.set('ยังไม่มีไฟล์เสียงของแถวนี้ กดสร้างก่อน')

    def _save(self, quiet=False):
        core.save_settings(self._collect())
        if not quiet:
            self.v_status.set(f'บันทึกการตั้งค่าแล้วที่ {core.SETTINGS_FILE}')

    # ---------- สร้างเสียง ----------
    def _generate(self, all_rows):
        if self.busy:
            return
        out_dir = self.v_dir.get().strip()
        if not out_dir:
            self.v_status.set('เลือกโฟลเดอร์เก็บไฟล์ก่อน')
            return
        ids = list(self.tree.get_children()) if all_rows else list(self.tree.selection())
        if not ids:
            self.v_status.set('เลือกแถวที่จะสร้างก่อน')
            return
        try:
            Path(out_dir).mkdir(parents=True, exist_ok=True)
        except OSError as exc:
            messagebox.showerror('สร้างโฟลเดอร์ไม่ได้', str(exc))
            return
        self._save(quiet=True)
        jobs = [(iid, *self._row(iid)) for iid in ids]
        self.busy = True
        self.btn_all.set_enabled(False)
        self.btn_sel.set_enabled(False)
        self.progress.configure(maximum=len(jobs), value=0)
        for iid, *_ in jobs:
            self._set_status(iid, STATUS_WAIT, 'wait')
        threading.Thread(target=self._worker, args=(jobs, out_dir, self._voice_id(), self._rate(), self._pitch()),
                         daemon=True).start()

    def _worker(self, jobs, out_dir, voice, rate, pitch):
        async def run():
            ok = fail = 0
            for iid, name, kind, text in jobs:
                self.events.put(('row', iid, STATUS_RUN, 'run'))
                try:
                    await core.build_file(kind, text, voice, rate, Path(out_dir) / f'{name}.mp3', pitch)
                    ok += 1
                    self.events.put(('row', iid, STATUS_DONE, 'done'))
                except Exception as exc:
                    fail += 1
                    self.events.put(('row', iid, STATUS_FAIL, 'fail'))
                    self.events.put(('log', f'{name}: {exc}'))
                self.events.put(('step',))
            self.events.put(('done', ok, fail))
        asyncio.run(run())

    def _drain_events(self):
        try:
            while True:
                ev = self.events.get_nowait()
                if ev[0] == 'row':
                    self._set_status(ev[1], ev[2], ev[3])
                elif ev[0] == 'step':
                    self.progress.step(1)
                elif ev[0] == 'log':
                    self.v_status.set(ev[1])
                elif ev[0] == 'done':
                    self.busy = False
                    self.btn_all.set_enabled(True)
                    self.btn_sel.set_enabled(True)
                    ok, fail = ev[1], ev[2]
                    if fail:
                        self.v_status.set(f'สร้างสำเร็จ {ok} ไฟล์ ไม่สำเร็จ {fail} ไฟล์ ตรวจอินเทอร์เน็ตแล้วกด "สร้างเฉพาะที่เลือก" อีกครั้ง')
                    else:
                        self.v_status.set(f'สร้างสำเร็จ {ok} ไฟล์ ที่ {self.v_dir.get()}')
        except queue.Empty:
            pass
        self.root.after(100, self._drain_events)

    def _on_close(self):
        if self.busy and not messagebox.askyesno('กำลังสร้างเสียง', 'ยังสร้างเสียงไม่เสร็จ ปิดโปรแกรมเลยไหม'):
            return
        self._save(quiet=True)
        self.root.destroy()


if __name__ == '__main__':
    try:
        from ctypes import windll
        windll.shcore.SetProcessDpiAwareness(1)  # ตัวอักษรคมบนจอความละเอียดสูง
    except Exception:
        pass
    root = tk.Tk()
    App(root)
    root.mainloop()
