-- ResFlow — บทบาท "พนักงานเสิร์ฟ / รับออเดอร์" (WAITER)
-- เปิดบิล สั่งเพิ่ม ใส่โต๊ะ แก้ชื่อได้ · รับเงิน ส่วนลด ปิดรอบ ไม่ได้ (ตาราง shared/cf-perms.js)
ALTER TABLE app_user DROP CONSTRAINT IF EXISTS app_user_role_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_role_check
    CHECK (role IN ('ADMIN','MANAGER','CASHIER','KITCHEN','VIEWER','WAITER'));
