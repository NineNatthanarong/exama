# ตั้งค่า Firebase และผู้ดูแล

ทำครั้งเดียวต่อโปรเจกต์ใน [Firebase Console](https://console.firebase.google.com/)

## 1. สร้างฐานข้อมูลและเว็บแอป

1. เปิด **Firestore Database** เลือก **Create database** แล้วเลือก **production mode** ภูมิภาคที่เลือกจะเปลี่ยนภายหลังไม่ได้
2. ที่ **Project settings > General > Your apps** เพิ่ม Web app แล้วนำค่า config ไปใส่ใน `.env`

## 2. เปิดวิธีเข้าสู่ระบบ

ที่ **Authentication > Sign-in method** ต้องเปิดทั้งสองอย่าง

- **Email/Password** สำหรับผู้ดูแล ไม่ต้องเปิด Email link
- **Anonymous** สำหรับผู้เข้าสอบ ถ้าไม่เปิดจะไม่มีใครเข้าสอบได้

Firebase จำกัดบัญชีใหม่ 100 บัญชีต่อชั่วโมงต่อ IP และผู้เข้าสอบหนึ่งเครื่องนับเป็นหนึ่งบัญชี ถ้ามีผู้สอบเกิน 100 เครื่องในเครือข่ายเดียวกัน ให้ตั้งเวลาเพิ่มโควตาสมัครบัญชีชั่วคราวใน **Authentication > Settings** ก่อนวันสอบ

## 3. สร้างผู้ดูแล

1. ที่ **Authentication > Users** กด **Add user** ใส่อีเมลและรหัสผ่านที่คาดเดายาก
2. คัดลอก **User UID** ของบัญชีนั้น
3. ที่ **Firestore Database > Data** สร้าง collection ชื่อ `admins`
4. ใส่ **Document ID** เป็น User UID และเพิ่ม field ใดก็ได้ เช่น `email` ระบบดูเพียงว่ามีเอกสารนี้อยู่

ผู้ดูแลคนถัดไปให้ทำข้อ 1, 2 และ 4 ซ้ำ
ถอนสิทธิ์ได้โดยลบเอกสารใน `admins` มีผลทันทีกับคำขอถัดไป แล้วปิดหรือลบบัญชีใน Authentication ด้วย

ใครก็สมัครบัญชีผ่าน API ของ Firebase ได้ แต่ถ้าไม่มีเอกสารใน `admins` จะไม่มีสิทธิ์ใดในระบบ

## 4. โดเมน

ที่ **Authentication > Settings > Authorized domains** เพิ่มโดเมนที่ใช้เปิดเว็บ และลบโดเมนที่ไม่ใช้

อย่าจำกัด API key ด้วย HTTP referrer ใน Google Cloud Console เว็บนี้ไม่ส่ง referrer (`Referrer-Policy: no-referrer`) คำขอจึงอาจถูกปฏิเสธทั้งหมด

## 5. Deploy กฎ

ทำตาม [FIRESTORE_RULES_FIX.md](FIRESTORE_RULES_FIX.md) ก่อนเปิดใช้งาน

## แก้ปัญหา

| อาการ | ตรวจ |
| --- | --- |
| เข้าสู่ระบบได้ แต่ขึ้นว่าไม่มีสิทธิ์ | Document ID ใน `admins` ต้องตรงกับ User UID ทุกตัวอักษร และ deploy กฎแล้ว |
| ผู้เข้าสอบตรวจรหัสไม่ได้ทุกคน | เปิด Anonymous แล้วหรือยัง และ API key ถูกจำกัดด้วย HTTP referrer อยู่หรือไม่ |
| ประมาณ 100 คนแรกเข้าได้ ที่เหลือเข้าไม่ได้ | โควตาบัญชีใหม่ต่อ IP ดูข้อ 2 |
| ลืมรหัสผ่านผู้ดูแล | **Authentication > Users > Reset password** |
