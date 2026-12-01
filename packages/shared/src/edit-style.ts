/**
 * Edit Style = ชุดกฎการตัดทั้งคลิป
 * - ค่าตัวเลข: โค้ดใช้ตรง ๆ (silence, scale, ความถี่ caption ฯลฯ)
 * - guidance: ข้อความกฎที่ต้องใช้วิจารณญาณ แทรกเข้า prompt ของ Claude
 */
import { z } from 'zod';

export const EditStyleSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().default(''),
  silence: z.object({
    thresholdDb: z.number().max(0),
    minSilenceSec: z.number().positive(),
    /** เก็บเสียงเผื่อหน้า/หลังช่วงพูด (วินาที) */
    paddingSec: z.number().min(0).max(0.5),
  }),
  shots: z.object({
    minSec: z.number().positive(),
    maxSec: z.number().positive(),
  }),
  hook: z.object({
    textPresetId: z.string(),
    durationSec: z.number().positive(),
    preferWideShot: z.boolean(),
  }),
  scaleCut: z.object({
    enabled: z.boolean(),
    /** ขนาด zoom ที่สลับกัน เช่น wide / medium / close-up */
    levels: z.array(z.number().min(1).max(3)).min(1),
    /** เปลี่ยนขนาดทุก ๆ กี่ช็อต [min, max] */
    changeEveryShots: z.tuple([z.number().int().positive(), z.number().int().positive()]),
    punchInScale: z.number().min(1).max(3),
  }),
  caption: z.object({
    mode: z.enum(['full', 'keyword', 'emphasis', 'none']),
    presetId: z.string(),
    /** ใส่คำเน้น 1 ครั้งทุก ๆ [min, max] วินาที */
    everySec: z.tuple([z.number().positive(), z.number().positive()]),
  }),
  loopEnding: z.object({
    enabled: z.boolean(),
    fallbackHookFrameSec: z.number().min(0).max(3),
  }),
  audio: z.object({
    music: z.boolean(),
    sfxDensity: z.enum(['none', 'low', 'medium', 'high']),
    targetLufs: z.number(),
  }),
  targetDurationSec: z.tuple([z.number().positive(), z.number().positive()]),
  guidance: z.string(),
});
export type EditStyle = z.infer<typeof EditStyleSchema>;
