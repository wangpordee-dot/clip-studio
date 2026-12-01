/**
 * อ่านผล FFmpeg silencedetect แล้วแปลงเป็นช่วงที่มีเสียงพูด
 */
import { mergeRanges } from './timeline.ts';
import type { TimeRange } from './edl.ts';

const START_RE = /silence_start:\s*(-?[\d.]+(?:e-?\d+)?)/;
const END_RE = /silence_end:\s*(-?[\d.]+(?:e-?\d+)?)/;

/**
 * แปลง stderr ของ `ffmpeg -af silencedetect` เป็นรายการช่วงเงียบ
 * ถ้าไฟล์จบขณะยังเงียบอยู่ (มี start ไม่มี end) จะปิดช่วงที่ durationSec
 */
export function parseSilenceDetect(stderr: string, durationSec: number): TimeRange[] {
  const out: TimeRange[] = [];
  let open: number | null = null;
  for (const line of stderr.split(/\r?\n/)) {
    const s = START_RE.exec(line);
    if (s) {
      open = Math.max(0, Number(s[1]));
      continue;
    }
    const e = END_RE.exec(line);
    if (e) {
      const end = Math.min(durationSec, Number(e[1]));
      const start = open ?? 0;
      if (end > start) out.push({ start, end });
      open = null;
    }
  }
  if (open !== null && durationSec > open) out.push({ start: open, end: durationSec });
  return out;
}

export interface SpeechRangeOptions {
  /** เก็บเผื่อหน้า/หลังช่วงพูด */
  paddingSec: number;
  /** ทิ้งช่วงพูดที่สั้นกว่านี้ (เสียงรบกวนสั้น ๆ) */
  minSpeechSec?: number;
}

/** ช่วงที่ไม่เงียบ (มีเสียงพูด) = ส่วนกลับของช่วงเงียบ + padding */
export function speechRanges(
  silences: TimeRange[],
  durationSec: number,
  { paddingSec, minSpeechSec = 0.15 }: SpeechRangeOptions,
): TimeRange[] {
  const raw: TimeRange[] = [];
  let cursor = 0;
  for (const s of mergeRanges(silences)) {
    if (s.start > cursor) raw.push({ start: cursor, end: s.start });
    cursor = Math.max(cursor, s.end);
  }
  if (durationSec > cursor) raw.push({ start: cursor, end: durationSec });

  const padded = raw
    .filter((r) => r.end - r.start >= minSpeechSec)
    .map((r) => ({
      start: Math.max(0, r.start - paddingSec),
      end: Math.min(durationSec, r.end + paddingSec),
    }));
  return mergeRanges(padded).map((r) => ({ start: round3(r.start), end: round3(r.end) }));
}

export function round3(n: number): number {
  return Math.round(n * 1000) / 1000;
}
