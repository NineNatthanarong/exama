# ระบบสอบออนไลน์

ระบบสอบแบบเขียนตอบ ผู้คุมสอบออกรหัสให้ผู้เข้าสอบทีละคน ดูสถานะระหว่างสอบ แล้วตรวจให้คะแนนด้วยตนเอง
เว็บเป็น React ที่เสิร์ฟด้วย nginx ใน Docker ข้อมูลและการยืนยันตัวตนใช้ Firebase

## เริ่มใช้ในเครื่อง (ไม่ต้องมีบัญชี Firebase)

ต้องมี Docker พร้อม Compose 2.24.4 ขึ้นไป

```bash
docker compose -f compose.emulator.yaml up -d --build
```

ครั้งแรกใช้เวลาหลายนาที เพราะต้องดาวน์โหลด Java และ Firebase Emulator

| หน้า | ที่อยู่ |
| --- | --- |
| ผู้เข้าสอบ | http://localhost:3000 |
| ผู้ดูแล | http://localhost:3000/admin |
| Emulator UI (ดูข้อมูลดิบ) | http://localhost:4000 |

บัญชีผู้ดูแลสำหรับพัฒนาคือ `SEED_ADMIN_EMAIL` และ `SEED_ADMIN_PASSWORD` ใน [.env.example](.env.example)

```bash
docker compose -f compose.emulator.yaml up -d --build --no-deps web   # แก้ src แล้ว build เว็บใหม่
docker compose -f compose.emulator.yaml stop                # หยุด ข้อมูลยังอยู่
docker compose -f compose.emulator.yaml down -v             # ลบข้อมูลทั้งหมด เริ่มใหม่
```

ข้อมูลถูกบันทึกลง volume ตอนสั่งหยุดเท่านั้น ถ้า Docker ถูกปิดกะทันหัน ข้อมูลตั้งแต่เปิดรอบนั้นจะหาย
เมื่อ Emulator เริ่มใหม่ ทุกเบราว์เซอร์จะหลุดจากระบบ ผู้เข้าสอบที่สอบค้างอยู่ต้องให้ผู้ดูแลปลดเครื่องเดิมก่อนเข้าต่อ (Firebase จริงไม่เป็นแบบนี้)
Emulator ไม่ตรวจสิทธิ์ผู้เรียกแบบระบบจริง จึงเปิดพอร์ตเฉพาะ `127.0.0.1` ห้ามนำไปใช้จัดสอบจริง

## ติดตั้งใช้งานจริง

1. ตั้งค่า Firebase และบัญชีผู้ดูแลตาม [FIREBASE_AUTH_SETUP.md](FIREBASE_AUTH_SETUP.md)
2. Deploy กฎฐานข้อมูลตาม [FIRESTORE_RULES_FIX.md](FIRESTORE_RULES_FIX.md) ถ้าเคยใช้ระบบรุ่นเก่า ต้องทำตามลำดับในไฟล์นั้น
3. สร้าง `.env` แล้วใส่ค่าของโปรเจกต์

   ```bash
   cp .env.example .env
   ```

4. เปิดระบบแบบใดแบบหนึ่ง

**มีโดเมน ให้ Caddy ออกใบรับรอง HTTPS ให้** ชี้ DNS มาที่เครื่อง เปิดพอร์ต 80 และ 443 แล้วตั้ง `DOMAIN` ใน `.env`

```bash
docker compose --profile tls up -d --build
```

**มี reverse proxy หรือ load balancer อยู่แล้ว** ให้ส่งต่อมาที่ `http://127.0.0.1:3000`

```bash
docker compose up -d --build
```

`WEB_BIND` มีค่าเริ่มต้นเป็น `127.0.0.1` พอร์ต 3000 จึงเข้าได้จากในเครื่องเท่านั้น เพราะเป็น HTTP ที่ไม่เข้ารหัส
ตั้งเป็น `0.0.0.0` เฉพาะเมื่อ proxy อยู่คนละเครื่องและเครือข่ายระหว่างกันเชื่อถือได้

อย่าเปิด `https://localhost` จาก Caddy ในเบราว์เซอร์ที่ใช้พัฒนา header HSTS อาจทำให้เบราว์เซอร์ไม่ยอมเปิด `http://localhost:3000` อีก

ถ้าขาดค่าที่จำเป็น container จะไม่เริ่มทำงาน และบอกชื่อตัวแปรที่ขาดใน `docker compose logs web`

## โครงสร้างระบบ

```text
เบราว์เซอร์ ──HTTPS──> Caddy ──> web (nginx: ไฟล์เว็บ, config.js, security headers)
     │
     └──────HTTPS──> Firebase Authentication
                     Cloud Firestore <── firestore.rules ตรวจทุกคำขอ
```

ไม่มี backend ของตัวเอง เบราว์เซอร์คุยกับ Firebase โดยตรง กฎทั้งหมดที่ต้องเชื่อถือได้จึงอยู่ใน `firestore.rules`

Image เดียวใช้ได้ทุกสภาพแวดล้อม ค่า Firebase ถูกเขียนลง `/config.js` ตอน container เริ่มทำงาน เปลี่ยน `.env` แล้วสั่ง `docker compose up -d` ได้เลย ไม่ต้อง build ใหม่

| ข้อมูล | เนื้อหา | ใครอ่านได้ |
| --- | --- | --- |
| `admins/{uid}` | รายชื่อผู้ดูแล แก้ได้จาก Console เท่านั้น | เจ้าของ uid |
| `exams/{id}` | ชุดข้อสอบ | ผู้ดูแล |
| `exam_sessions/{code}` | สถานะ คำตอบ และเหตุการณ์ของผู้เข้าสอบหนึ่งคน | ผู้ดูแล และเครื่องที่ผูกกับรหัส รหัสที่ยังไม่ผูกอ่านได้เมื่อรู้รหัส |
| `exam_sessions/{code}/private/paper` | คำถาม | ผู้ดูแล และเจ้าของรหัสหลังเริ่มสอบจนกว่าจะส่ง |
| `scores/{code}` | คะแนนและบันทึกผู้ตรวจ | ผู้ดูแล |

## ความปลอดภัย

บังคับที่ฝั่งเซิร์ฟเวอร์ แก้โค้ดในเบราว์เซอร์แล้วก็ข้ามไม่ได้

- ผู้ดูแลต้องมีชื่อใน `admins` การมีบัญชีอย่างเดียวไม่ให้สิทธิ์ใด
- รหัส 12 ตัวผูกกับเครื่องแรกที่เริ่มสอบ ย้ายเครื่องได้เมื่อผู้ดูแลปลดให้ โดยเวลาไม่เริ่มนับใหม่
- เวลาเริ่มและเวลาหมดใช้นาฬิกาของเซิร์ฟเวอร์ หลังหมดเวลา 60 วินาทีจะแก้คำตอบไม่ได้
- เมื่อบันทึกว่าผิดกติกาครบ 3 ครั้ง จะบันทึกคำตอบเพิ่มระหว่างสอบไม่ได้ ทำได้เพียงส่งข้อสอบ
- ส่งแล้วแก้ไม่ได้ และผู้เข้าสอบอ่านคะแนนไม่ได้

Container ของเว็บไม่ได้รันเป็น root ระบบไฟล์เป็นแบบอ่านอย่างเดียว ไม่มี Linux capability และ CSP อนุญาตให้ต่อเฉพาะโดเมนของ Firebase ที่ใช้

### ข้อจำกัดของการป้องกันทุจริต

การจับสลับแท็บ คัดลอก วาง และจังหวะพิมพ์ทำงานในเบราว์เซอร์ของผู้เข้าสอบ คนที่แก้โค้ดเป็นปิดการรายงานได้ และระบบมองไม่เห็นโทรศัพท์ เครื่องที่สอง หรือคนข้าง ๆ
ใช้เป็นข้อมูลประกอบ ไม่ใช่หลักฐานตัดสิน การแจ้งสำนวนคล้าย AI ก็ผิดพลาดได้
การสอบที่มีผลสำคัญควรมีผู้คุมสอบ หรือใช้เครื่องที่ล็อกให้เปิดได้เฉพาะหน้าสอบ

รหัสสอบใช้แทนตัวผู้เข้าสอบ ใครได้รหัสไปก่อนก็เริ่มสอบแทนได้ จึงควรแจกเป็นรายคนใกล้เวลาสอบ

## การดูแลระบบ

**อัปเดต** ทำระหว่างรอบสอบ ใส่แท็กทุกครั้งเพื่อให้ย้อนกลับได้

```bash
git pull
export WEB_TAG=$(git rev-parse --short HEAD)
docker compose up -d --build     # เพิ่ม --profile tls หลัง compose ถ้าใช้ Caddy
```

บันทึก `WEB_TAG` ที่ใช้อยู่ลงใน `.env` ด้วย ไม่เช่นนั้นการสั่งครั้งต่อไปจะกลับไปใช้ `latest`
ถ้า `firestore.rules` เปลี่ยน ให้ deploy กฎพร้อมกัน

**ย้อนเวอร์ชัน** ดูแท็กที่มีด้วย `docker image ls exama-web`

```bash
WEB_TAG=<แท็กเดิม> docker compose up -d --no-build
```

กฎ Firestore ไม่ย้อนตาม image ต้อง deploy ไฟล์จาก commit เดียวกัน

**สถานะและ log** log เก็บไฟล์ละ 10 MB ไม่เกิน 3 ไฟล์

```bash
docker compose ps                          # ต้องขึ้น healthy
curl http://127.0.0.1:3000/healthz         # ต้องได้ ok
docker compose logs -f web
```

`/healthz` บอกเพียงว่าเว็บเสิร์ฟไฟล์ได้ ไม่ได้ตรวจการเชื่อมต่อ Firebase

**สำรองข้อมูล** ก่อนและหลังทุกรอบสอบ โปรเจกต์ต้องเปิด billing และ bucket ต้องอยู่ในภูมิภาคที่ใช้กับฐานข้อมูลได้

```bash
gcloud firestore export gs://<bucket> --project <project-id>
gcloud firestore import gs://<bucket>/<โฟลเดอร์ที่ export สร้าง> --project <project-id>   # กู้คืน เขียนทับเอกสารที่ id ตรงกัน
```

ไฟล์สำรองมีคำตอบและชื่อผู้เข้าสอบ จำกัดสิทธิ์ของ bucket ให้เฉพาะผู้ที่จำเป็น บัญชีผู้ดูแลใน Authentication ไม่รวมอยู่ในไฟล์นี้
ใบรับรองของ Caddy อยู่ใน volume `caddy-data` ถ้าหาย Caddy จะขอใหม่เอง

## พัฒนาและทดสอบ

```bash
npm ci
npm test                          # unit test
npm run build
docker compose -f compose.emulator.yaml --profile test run --rm rules-test   # ทดสอบกฎ Firestore
WEB_TAG=test docker compose build web && docker/web/smoke-test.sh exama-web:test   # ทดสอบ image
```

การทดสอบกฎใช้ project id แยก จึงไม่ลบข้อมูลที่ใช้พัฒนา ถ้า `package-lock.json` เปลี่ยน ให้เพิ่ม `--build` หลัง `--rm` ซึ่งจะเริ่ม Emulator ใหม่ด้วย

CI รันทั้งสี่อย่างใน `.github/workflows/ci.yml`
