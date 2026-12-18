-- 018 · รับออเดอร์โดยยังไม่มีโต๊ะ (ค่าตั้ง walkInOrder)
-- บิลเปิดโต๊ะที่ยังไม่ผูกโต๊ะ: service_mode = OPEN_TABLE แต่ table_session_id ว่าง · ผูกโต๊ะทีหลังได้
-- ชื่อลูกค้า: ให้พนักงานเรียกถูกคนเมื่อยังไม่มีโต๊ะ — ซิงก์ขึ้น HQ ไปกับแถวบิล (trigger rf_outbox ส่งทั้งแถวอยู่แล้ว)
ALTER TABLE cf_order ADD COLUMN customer_name text;
