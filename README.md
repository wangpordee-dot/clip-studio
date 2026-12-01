# Clip Studio

เว็บแอปที่รันบนเครื่องตัวเอง สำหรับตัดคลิปพูดหน้ากล้อง (vlog) ให้เป็นคลิปแนวตั้ง 9:16 พร้อมโพสต์
AI ตัดหยาบให้ทั้งคลิป → คนตรวจและสั่งแก้ทีละช็อต → render

> **สถานะ: Phase 1** — อัปโหลดหลายไฟล์, ปรับเสียง, ทำไฟล์พรีวิว, ตัดช่วงเงียบ, ถอดเสียง (Whisper), แบ่งช็อต, พรีวิวแบบตัดต่อเนื่อง
> ยังไม่มี Claude (Phase 2), Remotion/preset (Phase 3–4), render (Phase 5)

## ติดตั้ง

ต้องมี 3 อย่างในเครื่อง:

| โปรแกรม | เวอร์ชัน | macOS | Windows |
|---|---|---|---|
| Node.js | 22 ขึ้นไป | `brew install node@22` | https://nodejs.org (LTS) |
| Python | 3.12 (แนะนำ) หรือ 3.11 | `brew install python@3.12` | https://www.python.org/downloads/ (ติ๊ก "Add to PATH") |
| FFmpeg | 6 ขึ้นไป | `brew install ffmpeg` | `winget install Gyan.FFmpeg` แล้วเปิด terminal ใหม่ |

แล้วรันในโฟลเดอร์โปรเจกต์:

```bash
npm install
npm run setup:py
cp .env.example .env
npm run check
```

- `npm run setup:py` สร้าง Python venv ที่ `python/.venv` และติดตั้ง faster-whisper
- Windows ใช้ `copy .env.example .env` แทน `cp`
- `npm run check` ตรวจว่าทุกอย่างพร้อม (✅ ครบ = ใช้ได้)

## ใช้งาน

```bash
npm run dev
```

เปิด http://localhost:8771

ครั้งแรกที่ถอดเสียง ระบบจะดาวน์โหลดโมเดล Whisper อัตโนมัติ (`large-v3` ประมาณ 3 GB เก็บไว้ที่ `data/models/`)

### ตั้งค่าใน `.env`

| ค่า | ความหมาย |
|---|---|
| `WHISPER_MODEL` | `large-v3` แม่นสุด (ช้าบน CPU ~1–3 เท่าของความยาวคลิป) · `medium` · `small` เร็ว ใช้ตอนทดสอบ |
| `WHISPER_DEVICE` | `auto` (ใช้ GPU NVIDIA ถ้ามี) · `cpu` · `cuda` |
| `WHISPER_LANGUAGE` | `th` แนะนำถ้าพูดไทยปนอังกฤษ · ว่าง = ตรวจจับเอง (ตรวจครั้งเดียวต่อไฟล์ อาจผิดถ้าต้นคลิปพูดอังกฤษ) |
| `ANTHROPIC_API_KEY` | ต้องใช้ตั้งแต่ Phase 2 |
| `PORT` | ค่าเริ่ม 8771 |
| `FFMPEG_PATH` / `FFPROBE_PATH` / `PYTHON_PATH` | ระบุเองถ้าไม่ได้อยู่ใน PATH |

### คำสั่งอื่น

| คำสั่ง | ทำอะไร |
|---|---|
| `npm test` | unit test (EDL schema, timeline, silence parser, แบ่งช็อต, zoom) |
| `npm run typecheck` | ตรวจ TypeScript ทั้งโปรเจกต์ |
| `npm run make-test-clip` | สร้างคลิปทดสอบ 2 ไฟล์ (ใช้ TTS ของเครื่อง) ที่ `data/test-clips/` |
| `npm run gen-sfx` | สร้าง SFX placeholder ที่ `assets/sfx/` |
| `npm run build` แล้ว `npm start` | โหมด production (ไม่มี hot reload) |

## โครงสร้าง

```
packages/shared/   EDL schema (zod), Edit Style, timeline math, silence parser, แบ่งช็อต — ใช้ร่วม server + เว็บ
apps/server/       Fastify: API, คิวงาน + SSE, pipeline (FFmpeg / Whisper), SQLite
apps/web/          Vite + React + Tailwind: หน้า 4 ขั้น, Motion Lab, Brand Kit
presets/           edit-styles/vlog-energy.json (กฎการตัดทั้งคลิป), custom/ (Phase 6)
python/            transcribe.py (faster-whisper)
assets/sfx/        sfx.json + ไฟล์เสียง (placeholder — เอาไฟล์ที่มีไลเซนส์มาวางทับชื่อเดียวกันได้)
data/              โปรเจกต์ + โมเดล (ไม่อยู่ใน git)
```

ไฟล์ต้นฉบับไม่ถูกแก้ไขเลย ทุกการตัดเก็บใน EDL (`edl` ใน SQLite) ส่วนไฟล์ที่ระบบสร้างเพิ่ม (พรีวิว, เสียงที่ปรับแล้ว, transcript) อยู่ใน `data/projects/<id>/`

## หมายเหตุไลเซนส์

- **Remotion** (ใช้ตั้งแต่ Phase 3) ใช้ฟรีสำหรับบุคคลและบริษัทที่มีพนักงานไม่เกิน 3 คน ถ้ามากกว่านั้นต้องซื้อ Company License
- **SFX** ใน `assets/sfx/` เป็นเสียงสังเคราะห์ placeholder — ถ้าใช้ทำงานให้แบรนด์ควรใช้คลังเสียงที่มีไลเซนส์
