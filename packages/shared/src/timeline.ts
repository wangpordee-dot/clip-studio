/**
 * แปลงเวลาไฟล์ต้นฉบับ (srcStart/srcEnd + cuts) → เวลาบน timeline ของคลิปที่ตัดแล้ว
 */
import type { Shot, TimeRange } from './edl.ts';

type ShotLike = Pick<Shot, 'id' | 'srcStart' | 'srcEnd' | 'keep'> & { cuts?: TimeRange[] };

export interface TimelineSegment {
  srcStart: number;
  srcEnd: number;
  timelineStart: number;
}

export interface TimelineEntry {
  shotId: string;
  /** ลำดับบน timeline (นับเฉพาะช็อตที่เก็บไว้) */
  index: number;
  timelineStart: number;
  timelineEnd: number;
  duration: number;
  segments: TimelineSegment[];
}

export interface Timeline {
  entries: TimelineEntry[];
  duration: number;
}

/** รวมช่วงที่ทับกัน/ติดกัน และเรียงตามเวลา */
export function mergeRanges(ranges: TimeRange[]): TimeRange[] {
  const sorted = ranges.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const out: TimeRange[] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else out.push({ start: r.start, end: r.end });
  }
  return out;
}

/** ช่วงที่เหลือจริงของช็อต หลังหักช่วงที่ตัด (cuts) ออก */
export function keptRanges(shot: ShotLike): TimeRange[] {
  const cuts = mergeRanges(
    (shot.cuts ?? []).map((c) => ({
      start: Math.max(c.start, shot.srcStart),
      end: Math.min(c.end, shot.srcEnd),
    })),
  );
  const out: TimeRange[] = [];
  let cursor = shot.srcStart;
  for (const c of cuts) {
    if (c.start > cursor) out.push({ start: cursor, end: c.start });
    cursor = Math.max(cursor, c.end);
  }
  if (shot.srcEnd > cursor) out.push({ start: cursor, end: shot.srcEnd });
  return out;
}

export function shotDuration(shot: ShotLike): number {
  return keptRanges(shot).reduce((sum, r) => sum + (r.end - r.start), 0);
}

/** สร้าง timeline จากรายการช็อต (ข้ามช็อตที่ keep=false) */
export function buildTimeline(shots: ShotLike[]): Timeline {
  const entries: TimelineEntry[] = [];
  let t = 0;
  for (const shot of shots) {
    if (!shot.keep) continue;
    const segments: TimelineSegment[] = [];
    const start = t;
    for (const r of keptRanges(shot)) {
      segments.push({ srcStart: r.start, srcEnd: r.end, timelineStart: t });
      t += r.end - r.start;
    }
    if (segments.length === 0) continue;
    entries.push({
      shotId: shot.id,
      index: entries.length,
      timelineStart: start,
      timelineEnd: t,
      duration: t - start,
      segments,
    });
  }
  return { entries, duration: t };
}

/** เวลาในไฟล์ต้นฉบับ → เวลาบน timeline (null ถ้าเวลานั้นถูกตัดทิ้ง) */
export function srcToTimeline(entry: TimelineEntry, srcTime: number): number | null {
  for (const s of entry.segments) {
    if (srcTime >= s.srcStart && srcTime <= s.srcEnd) return s.timelineStart + (srcTime - s.srcStart);
  }
  return null;
}

/** เวลาบน timeline → ช็อตและเวลาในไฟล์ต้นฉบับ */
export function timelineToSrc(
  timeline: Timeline,
  t: number,
): { entry: TimelineEntry; srcTime: number } | null {
  for (const entry of timeline.entries) {
    if (t < entry.timelineStart || t > entry.timelineEnd) continue;
    for (const s of entry.segments) {
      const segEnd = s.timelineStart + (s.srcEnd - s.srcStart);
      if (t >= s.timelineStart && t <= segEnd) return { entry, srcTime: s.srcStart + (t - s.timelineStart) };
    }
  }
  return null;
}

/**
 * แปลงวินาที → เฟรม โดยปัดจากเวลาสะสม (ไม่ปัดทีละช็อต) กันเวลาเลื่อนสะสมในคลิปยาว
 */
export function toFrameRange(timelineStart: number, timelineEnd: number, fps: number) {
  const from = Math.round(timelineStart * fps);
  const to = Math.round(timelineEnd * fps);
  return { from, durationInFrames: Math.max(1, to - from) };
}

export function formatTime(sec: number): string {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r.toFixed(1).padStart(4, '0')}`;
}
