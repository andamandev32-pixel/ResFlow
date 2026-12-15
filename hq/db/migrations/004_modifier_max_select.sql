-- เพดานจำนวนตัวเลือกของกลุ่ม MULTI (สาขามีคอลัมน์นี้อยู่แล้ว) · NULL = ไม่จำกัด
ALTER TABLE hq_modifier_group ADD COLUMN max_select integer CHECK (max_select IS NULL OR max_select >= 1);
