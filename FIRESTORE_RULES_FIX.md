# Deploy กฎ Firestore

กฎอยู่ใน `firestore.rules` และเป็นสิ่งเดียวที่กั้นข้อมูลสอบจากบุคคลภายนอก
ห้ามใช้ `allow read, write: if true` แม้ชั่วคราว เพราะทุกคนที่เปิดเว็บได้จะอ่านข้อสอบและแก้คำตอบได้ทั้งหมด

## คำสั่ง

```bash
npx firebase-tools login
npx firebase-tools deploy --only firestore:rules --project <project-id>
```

กฎใหม่อาจใช้เวลาประมาณหนึ่งนาทีกว่าจะมีผล ดูกฎที่ใช้อยู่และประวัติได้ที่ **Firestore Database > Rules**

ทดสอบก่อน deploy ทุกครั้ง

```bash
docker compose -f compose.emulator.yaml --profile test run --rm rules-test
```

## โปรเจกต์ที่ใช้ระบบรุ่นเก่าอยู่

ทำระหว่างรอบสอบ ขณะไม่มีใครกำลังสอบ และต้องเรียงตามนี้

1. **สำรองข้อมูล** ตามหัวข้อการดูแลระบบใน [README.md](README.md)
2. **เพิ่ม `admins/{uid}` ให้ผู้ดูแลเดิมทุกคน** ตามข้อ 3 ใน [FIREBASE_AUTH_SETUP.md](FIREBASE_AUTH_SETUP.md) ถ้า deploy กฎก่อน ผู้ดูแลจะเข้าใช้งานไม่ได้จนกว่าจะเพิ่ม
3. **เปิด Anonymous** ใน Authentication
4. **Deploy กฎและเว็บใหม่ต่อกันทันที** เว็บเก่าใช้กับกฎใหม่ไม่ได้ และเว็บใหม่ใช้กับกฎเก่าไม่ปลอดภัย

   ```bash
   npx firebase-tools deploy --only firestore:rules --project <project-id>
   docker compose up -d --build
   ```

   เพิ่ม `--profile tls` หลัง `docker compose` ถ้าใช้ Caddy

5. **ตรวจ** เข้าสู่ระบบผู้ดูแล ออกรหัสหนึ่งรหัส ลองสอบและส่ง แล้วลบรหัสทดสอบ

ผลกับข้อมูลเดิม

- รหัสเก่า 9 ตัวที่ยังสอบไม่เสร็จใช้ไม่ได้อีก ต้องออกรหัสใหม่
- ผลสอบเก่าที่ส่งแล้วยังเปิดดูได้

ถ้าต้องย้อนกลับ ให้ย้อนทั้งกฎและเว็บไปที่ commit เดียวกัน กฎรุ่นเก่าเปิดข้อมูลให้ทุกคน จึงไม่ควรย้อนกฎขณะมีข้อสอบหรือคำตอบอยู่ในระบบ
