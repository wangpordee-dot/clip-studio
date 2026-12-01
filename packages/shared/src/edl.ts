/**
 * EDL (Edit Decision List) — สัญญากลางของทั้งระบบ
 * Claude สร้าง/แก้, UI แสดง/แก้, Remotion render จากตัวนี้
 * ทุกเวลาเป็นวินาที อ้างอิงไฟล์ต้นฉบับ (src*) — ไม่แก้ไฟล์ต้นฉบับเด็ดขาด
 */
import { z } from 'zod';

export const EDL_SCHEMA_VERSION = 1;

const sec = z.number().finite().nonnegative();
const unit = z.number().min(0).max(1);

export const WordSchema = z.object({
  text: z.string(),
  start: sec,
  end: sec,
  /** ความมั่นใจของ Whisper 0–1 */
  prob: unit.optional(),
});
export type Word = z.infer<typeof WordSchema>;

export const TimeRangeSchema = z
  .object({ start: sec, end: sec })
  .refine((r) => r.end > r.start, { message: 'end ต้องมากกว่า start' });
export type TimeRange = z.infer<typeof TimeRangeSchema>;

export const ProbeSchema = z.object({
  durationSec: sec,
  /** ขนาดที่แสดงผลจริง (หลังหมุนตาม metadata แล้ว) */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  fps: z.number().positive(),
  hasAudio: z.boolean(),
  videoCodec: z.string().optional(),
  rotation: z.number().optional(),
});
export type Probe = z.infer<typeof ProbeSchema>;

/** คลิปดิบหลัก (พูดหน้ากล้อง) — อัปโหลดได้หลายไฟล์ */
export const SourceClipSchema = z.object({
  id: z.string(),
  /** ลำดับตอนอัปโหลด (ไม่ใช่ลำดับในเรื่อง) */
  order: z.number().int().nonnegative(),
  filename: z.string(),
  probe: ProbeSchema.optional(),
});
export type SourceClip = z.infer<typeof SourceClipSchema>;

/** ภาพ/คลิปประกอบ (B-roll, insert) */
export const AssetSchema = z.object({
  id: z.string(),
  filename: z.string(),
  kind: z.enum(['image', 'video']),
  probe: ProbeSchema.optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

export const CaptionModeSchema = z.enum(['full', 'keyword', 'emphasis', 'none']);
export type CaptionMode = z.infer<typeof CaptionModeSchema>;

export const FaceAnchorSchema = z.object({ x: unit, y: unit });

export const MotionSchema = z.object({
  type: z.enum(['none', 'zoomIn', 'zoomOut', 'zoomInOut', 'punchIn', 'slowOut', 'scaleCut']),
  /** ความแรงของ motion แบบเคลื่อนไหว 0–1 */
  intensity: unit.default(0.5),
  /** สำหรับ scaleCut/punchIn: ขนาด digital zoom (1.0 = wide) */
  scale: z.number().min(1).max(3).optional(),
  /** จุดกึ่งกลางใบหน้า (normalized 0–1) ที่ใช้เป็นจุดศูนย์กลางการ zoom */
  faceAnchor: FaceAnchorSchema.optional(),
});
export type Motion = z.infer<typeof MotionSchema>;

export const TextOverlaySchema = z.object({
  presetId: z.string(),
  text: z.string(),
  behindSubject: z.boolean().default(false),
  font: z.string().optional(),
  color: z.string().optional(),
  size: z.number().positive().optional(),
  opacity: unit.default(1),
});

export const BrollSchema = z.object({
  assetId: z.string(),
  mode: z.enum(['fullscreen', 'pip', 'split']),
  /** เวลาภายในช็อต (วินาทีบน timeline ของช็อต) */
  start: sec,
  end: sec,
});

export const SfxCueSchema = z.object({
  sfxId: z.string(),
  /** เวลาภายในช็อต (วินาทีบน timeline ของช็อต) */
  at: sec,
  volume: unit.default(0.7),
});

export const ShotSchema = z
  .object({
    id: z.string(),
    /** ไฟล์ต้นฉบับที่ช็อตนี้มาจาก */
    sourceId: z.string(),
    srcStart: sec,
    srcEnd: sec,
    /** ช่วงที่ตัดทิ้งภายในช็อต (เช่น คลิกตัดคำ) — เวลาบนไฟล์ต้นฉบับ */
    cuts: z.array(TimeRangeSchema).default([]),
    transcript: z.array(WordSchema).default([]),
    keep: z.boolean().default(true),
    approved: z.boolean().default(false),
    caption: z
      .object({
        mode: CaptionModeSchema,
        keywords: z.array(z.string()).default([]),
        presetId: z.string(),
      })
      .optional(),
    textOverlay: TextOverlaySchema.optional(),
    motion: MotionSchema.optional(),
    broll: BrollSchema.optional(),
    sfx: z.array(SfxCueSchema).default([]),
    transitionIn: z.enum(['cut', 'fade', 'whip', 'zoom']).default('cut'),
    /** เหตุผลที่ Claude เลือก (แสดงใน UI) */
    notes: z.string().optional(),
  })
  .refine((s) => s.srcEnd > s.srcStart, { message: 'srcEnd ต้องมากกว่า srcStart', path: ['srcEnd'] })
  .refine((s) => s.cuts.every((c) => c.start >= s.srcStart && c.end <= s.srcEnd), {
    message: 'ช่วงที่ตัด (cuts) ต้องอยู่ภายในช็อต',
    path: ['cuts'],
  });
export type Shot = z.infer<typeof ShotSchema>;
export type ShotInput = z.input<typeof ShotSchema>;

export const HookSchema = z.object({
  textPresetId: z.string(),
  lines: z.array(z.string()).max(4),
});

export const LoopEndingSchema = z.object({
  type: z.enum(['none', 'sentence', 'hookFrame']),
  /** hookFrame: ความยาวที่ใช้ภาพ hook ซ้ำท้ายคลิป */
  durationSec: z.number().min(0).max(3).optional(),
});

export const ProjectStatusSchema = z.enum(['draft', 'uploaded', 'generating', 'review', 'rendering', 'done', 'error']);
export type ProjectStatus = z.infer<typeof ProjectStatusSchema>;

export const EdlSchema = z.object({
  schemaVersion: z.literal(EDL_SCHEMA_VERSION),
  editStyleId: z.string(),
  hook: HookSchema.optional(),
  loopEnding: LoopEndingSchema.default({ type: 'none' }),
  /** ลำดับใน array = ลำดับบน timeline */
  shots: z.array(ShotSchema),
});
export type Edl = z.infer<typeof EdlSchema>;
export type EdlInput = z.input<typeof EdlSchema>;

export const ProjectSchema = z.object({
  id: z.string(),
  title: z.string(),
  brandKitId: z.string().optional(),
  userBrief: z.string().optional(),
  targetDurationSec: z.number().positive().optional(),
  status: ProjectStatusSchema,
  sources: z.array(SourceClipSchema),
  assets: z.array(AssetSchema),
  edl: EdlSchema.optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Project = z.infer<typeof ProjectSchema>;

export const BrandKitSchema = z.object({
  id: z.string(),
  name: z.string(),
  fonts: z.object({ heading: z.string(), body: z.string() }),
  colors: z.object({ primary: z.string(), accent: z.string(), text: z.string(), bg: z.string() }),
  editStyleId: z.string().default('vlog-energy'),
  defaultTextPresets: z.array(z.string()).default([]),
  defaultCaptionPreset: z.string().optional(),
  tone: z.string().default(''),
  logo: z.string().optional(),
  silence: z
    .object({ thresholdDb: z.number().max(0), minSilenceSec: z.number().positive() })
    .optional(),
});
export type BrandKit = z.infer<typeof BrandKitSchema>;

export function parseEdl(data: unknown): Edl {
  return EdlSchema.parse(data);
}
