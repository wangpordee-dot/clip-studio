/**
 * แบ่งช็อตเบื้องต้น (ไม่มี AI): ช่วงพูดจาก silencedetect + คำจาก Whisper
 * ช่วงที่ยาวเกิน maxSec จะถูกแบ่งตรงช่องว่างระหว่างคำที่กว้างที่สุด
 */
import type { ShotInput, TimeRange, Word } from './edl.ts';
import { round3 } from './silence.ts';

export interface BuildShotsOptions {
  sourceId: string;
  ranges: TimeRange[];
  words: Word[];
  minSec: number;
  maxSec: number;
  makeId: () => string;
}

const overlap = (w: Word, start: number, end: number) => Math.min(w.end, end) - Math.max(w.start, start);

/** คำที่คาบเกี่ยวกับช่วงเวลา (Whisper มักให้เวลาเริ่มคำแรกเร็วเกินจริง จึงไม่ใช้จุดกึ่งกลาง) */
export function wordsInRange(words: Word[], start: number, end: number): Word[] {
  return words.filter((w) => overlap(w, start, end) > 0);
}

/**
 * จับคู่คำกับช่วงที่คาบเกี่ยวมากที่สุด (คำหนึ่งอยู่ได้ช่วงเดียว)
 * แล้วบีบเวลาของคำให้อยู่ในช่วงนั้น — คำที่อยู่ในช่วงเงียบทั้งคำถูกทิ้ง
 */
export function assignWords(words: Word[], ranges: TimeRange[]): Word[][] {
  const out: Word[][] = ranges.map(() => []);
  for (const w of words) {
    let best = -1;
    let bestOv = 0;
    for (let i = 0; i < ranges.length; i++) {
      const ov = overlap(w, ranges[i]!.start, ranges[i]!.end);
      if (ov > bestOv) {
        bestOv = ov;
        best = i;
      }
    }
    if (best < 0) continue;
    const r = ranges[best]!;
    out[best]!.push({ ...w, start: Math.max(w.start, r.start), end: Math.min(w.end, r.end) });
  }
  return out;
}

/** แบ่งช่วงที่ยาวเกินไปตรงช่องว่างระหว่างคำ (recursive) */
export function splitLongRange(range: TimeRange, words: Word[], minSec: number, maxSec: number): TimeRange[] {
  const len = range.end - range.start;
  if (len <= maxSec) return [range];
  const inside = wordsInRange(words, range.start, range.end);
  let best: { at: number; gap: number } | null = null;
  for (let i = 0; i < inside.length - 1; i++) {
    const a = inside[i]!;
    const b = inside[i + 1]!;
    const at = (a.end + b.start) / 2;
    if (at - range.start < minSec || range.end - at < minSec) continue;
    const gap = b.start - a.end;
    // ชอบช่องว่างกว้าง และใกล้กึ่งกลาง (กันได้ช็อตสั้นยาวไม่สมดุล)
    const centerPenalty = Math.abs(at - (range.start + len / 2)) / len;
    const score = gap - centerPenalty * 0.1;
    if (!best || score > best.gap) best = { at, gap: score };
  }
  if (!best) {
    // ไม่มีคำให้แบ่ง → แบ่งครึ่งตามเวลา
    if (len < minSec * 2) return [range];
    best = { at: range.start + len / 2, gap: 0 };
  }
  const at = round3(best.at);
  return [
    ...splitLongRange({ start: range.start, end: at }, words, minSec, maxSec),
    ...splitLongRange({ start: at, end: range.end }, words, minSec, maxSec),
  ];
}

export function buildShotsFromSpeech(opts: BuildShotsOptions): ShotInput[] {
  const { sourceId, ranges, words, minSec, maxSec, makeId } = opts;
  const shots: ShotInput[] = [];
  const pieces = ranges.flatMap((r) => splitLongRange(r, words, minSec, maxSec));
  const assigned = assignWords(words, pieces);
  for (const [i, piece] of pieces.entries()) {
    const transcript = assigned[i]!;
    const hasSpeech = transcript.some((w) => w.text.trim().length > 0);
    shots.push({
      id: makeId(),
      sourceId,
      srcStart: piece.start,
      srcEnd: piece.end,
      transcript,
      keep: hasSpeech,
      notes: hasSpeech ? undefined : 'ไม่พบคำพูดในช่วงนี้ (อาจเป็นเสียงรบกวน)',
    });
  }
  return shots;
}
