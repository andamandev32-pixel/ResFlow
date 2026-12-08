-- ล้าง IP ตัวอย่างที่ seed เคยใส่ให้อุปกรณ์ (192.168.1.21 …) — ของจริงมาจากการจับคู่และ heartbeat
-- เครื่องที่จับคู่แล้วใช้ IP ตอนจับคู่ไปก่อน · เครื่องพิมพ์ใช้ printer_host ไม่ใช้คอลัมน์นี้
UPDATE device SET ip = CASE WHEN kind = 'PRINTER' THEN NULL ELSE paired_ip END;
