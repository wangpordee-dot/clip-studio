import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { EDL_SCHEMA_VERSION, EdlSchema, ShotSchema } from '../src/edl.ts';
import { EditStyleSchema } from '../src/edit-style.ts';
import { buildShotsFromSpeech, splitLongRange } from '../src/shots.ts';
import { zoomLimitFor } from '../src/zoom.ts';

const baseShot = { id: 's1', sourceId: 'src1', srcStart: 1, srcEnd: 3 };

describe('ShotSchema', () => {
  it('เติมค่าเริ่มต้น', () => {
    const s = ShotSchema.parse(baseShot);
    expect(s).toMatchObject({ keep: true, approved: false, cuts: [], sfx: [], transcript: [], transitionIn: 'cut' });
  });

  it('ปฏิเสธ srcEnd <= srcStart', () => {
    expect(ShotSchema.safeParse({ ...baseShot, srcEnd: 1 }).success).toBe(false);
  });

  it('ปฏิเสธ cuts ที่อยู่นอกช็อต', () => {
    expect(ShotSchema.safeParse({ ...baseShot, cuts: [{ start: 0.5, end: 1.5 }] }).success).toBe(false);
    expect(ShotSchema.safeParse({ ...baseShot, cuts: [{ start: 1.5, end: 2 }] }).success).toBe(true);
  });

  it('รับ motion scaleCut + faceAnchor และปฏิเสธ anchor นอก 0–1', () => {
    const ok = { ...baseShot, motion: { type: 'scaleCut', scale: 1.4, faceAnchor: { x: 0.5, y: 0.3 } } };
    expect(ShotSchema.safeParse(ok).success).toBe(true);
    const bad = { ...baseShot, motion: { type: 'scaleCut', scale: 1.4, faceAnchor: { x: 1.5, y: 0.3 } } };
    expect(ShotSchema.safeParse(bad).success).toBe(false);
  });

  it('caption mode emphasis', () => {
    const s = ShotSchema.parse({
      ...baseShot,
      caption: { mode: 'emphasis', keywords: ['เพิ่มขึ้น'], presetId: 'outlined-word-pop' },
    });
    expect(s.caption?.mode).toBe('emphasis');
  });
});

describe('EdlSchema', () => {
  it('ต้องมี schemaVersion ที่ถูกต้อง และ loopEnding มีค่าเริ่ม', () => {
    const edl = EdlSchema.parse({ schemaVersion: EDL_SCHEMA_VERSION, editStyleId: 'vlog-energy', shots: [baseShot] });
    expect(edl.loopEnding).toEqual({ type: 'none' });
    expect(EdlSchema.safeParse({ schemaVersion: 999, editStyleId: 'x', shots: [] }).success).toBe(false);
  });
});

describe('Edit style vlog-energy.json', () => {
  it('ผ่าน schema', () => {
    const path = fileURLToPath(new URL('../../../presets/edit-styles/vlog-energy.json', import.meta.url));
    const style = EditStyleSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
    expect(style.silence.paddingSec).toBeGreaterThanOrEqual(0.04);
    expect(style.silence.paddingSec).toBeLessThanOrEqual(0.06);
    expect(style.caption.mode).toBe('emphasis');
  });
});

describe('แบ่งช็อต', () => {
  const words = [
    { text: 'วันนี้', start: 0.1, end: 0.6 },
    { text: 'จะ', start: 0.65, end: 0.8 },
    { text: 'เล่า', start: 0.85, end: 1.2 },
    { text: 'เรื่อง', start: 2.4, end: 2.9 }, // ช่องว่างกว้าง 1.2–2.4
    { text: 'คาเฟ่', start: 3.0, end: 3.6 },
    { text: 'ค่ะ', start: 3.7, end: 4.0 },
  ];

  it('ช่วงยาวเกิน maxSec แบ่งตรงช่องว่างที่กว้างที่สุด', () => {
    expect(splitLongRange({ start: 0, end: 4.1 }, words, 0.6, 3)).toEqual([
      { start: 0, end: 1.8 },
      { start: 1.8, end: 4.1 },
    ]);
  });

  it('buildShotsFromSpeech ใส่ transcript และตัดช่วงไม่มีคำพูด', () => {
    let n = 0;
    const shots = buildShotsFromSpeech({
      sourceId: 'src1',
      ranges: [
        { start: 0, end: 4.1 },
        { start: 6, end: 6.5 },
      ],
      words,
      minSec: 0.6,
      maxSec: 3,
      makeId: () => `s${++n}`,
    });
    expect(shots.map((s) => [s.srcStart, s.srcEnd, s.keep, s.transcript?.length])).toEqual([
      [0, 1.8, true, 3],
      [1.8, 4.1, true, 3],
      [6, 6.5, false, 0],
    ]);
  });
});

describe('จับคู่คำกับช็อต', () => {
  it('คำแรกที่ Whisper ให้เวลาเริ่มเร็วเกิน (กินช่วงเงียบ) ยังอยู่ในช็อต และเวลาถูกบีบเข้าช็อต', () => {
    const shots = buildShotsFromSpeech({
      sourceId: 'src1',
      ranges: [
        { start: 0, end: 2.68 },
        { start: 4.97, end: 8.98 },
      ],
      words: [
        { text: 'channel.', start: 2.18, end: 2.6 },
        { text: 'Today', start: 4.52, end: 5.24 }, // จุดกึ่งกลาง 4.88 อยู่นอกช็อต
        { text: 'I', start: 5.24, end: 5.52 },
        { text: 'noise', start: 3.0, end: 3.5 }, // อยู่ในช่วงเงียบทั้งคำ → ทิ้ง
      ],
      minSec: 0.6,
      maxSec: 6,
      makeId: () => 'x',
    });
    expect(shots[1]!.transcript!.map((w) => w.text)).toEqual(['Today', 'I']);
    expect(shots[1]!.transcript![0]!.start).toBe(4.97);
    expect(shots.flatMap((s) => s.transcript!.map((w) => w.text))).not.toContain('noise');
  });

  it('คำที่คร่อมจุดแบ่งช็อตอยู่ช็อตเดียว (ช็อตที่ทับมากกว่า)', () => {
    const [a, b] = buildShotsFromSpeech({
      sourceId: 's',
      ranges: [
        { start: 0, end: 1 },
        { start: 1, end: 2 },
      ],
      words: [{ text: 'คร่อม', start: 0.7, end: 1.1 }],
      minSec: 0.5,
      maxSec: 6,
      makeId: () => 'x',
    });
    expect(a!.transcript!.length).toBe(1);
    expect(b!.transcript!.length).toBe(0);
  });
});

describe('zoomLimitFor', () => {
  it('4K แนวตั้ง = 2.0x ไม่มีคำเตือน', () => {
    expect(zoomLimitFor({ width: 2160, height: 3840 })).toEqual({ maxScale: 2, warnings: [] });
  });
  it('1080p แนวตั้ง = 1.5x พร้อมคำเตือน', () => {
    const r = zoomLimitFor({ width: 1080, height: 1920 });
    expect(r.maxScale).toBe(1.5);
    expect(r.warnings.length).toBe(1);
  });
  it('1080p แนวนอน เตือนเรื่องครอปด้วย', () => {
    expect(zoomLimitFor({ width: 1920, height: 1080 }).warnings.length).toBe(2);
  });
});
