import { describe, expect, it } from 'vitest';
import {
  buildTimeline,
  keptRanges,
  mergeRanges,
  shotDuration,
  srcToTimeline,
  timelineToSrc,
  toFrameRange,
} from '../src/timeline.ts';

const shot = (id: string, srcStart: number, srcEnd: number, extra: object = {}) => ({
  id,
  srcStart,
  srcEnd,
  keep: true,
  cuts: [],
  ...extra,
});

describe('keptRanges / shotDuration', () => {
  it('หักช่วง cuts ออก (รวมช่วงทับกันและตัดส่วนเกินขอบ)', () => {
    const s = shot('a', 10, 20, {
      cuts: [
        { start: 12, end: 13 },
        { start: 12.5, end: 14 },
        { start: 19, end: 25 },
      ],
    });
    expect(keptRanges(s)).toEqual([
      { start: 10, end: 12 },
      { start: 14, end: 19 },
    ]);
    expect(shotDuration(s)).toBe(7);
  });

  it('cuts ครอบทั้งช็อต = ความยาว 0', () => {
    expect(shotDuration(shot('a', 1, 2, { cuts: [{ start: 0, end: 3 }] }))).toBe(0);
  });

  it('mergeRanges เรียงและรวมช่วงติดกัน', () => {
    expect(
      mergeRanges([
        { start: 5, end: 6 },
        { start: 1, end: 2 },
        { start: 2, end: 3 },
      ]),
    ).toEqual([
      { start: 1, end: 3 },
      { start: 5, end: 6 },
    ]);
  });
});

describe('buildTimeline', () => {
  const shots = [
    shot('a', 10, 12),
    shot('b', 0, 5, { keep: false }),
    shot('c', 30, 34, { cuts: [{ start: 31, end: 32 }] }),
    shot('d', 2, 2.5),
  ];
  const tl = buildTimeline(shots);

  it('ข้ามช็อตที่ไม่เก็บ และต่อเวลาเรียงกัน', () => {
    expect(tl.entries.map((e) => [e.shotId, e.index, e.timelineStart, e.timelineEnd])).toEqual([
      ['a', 0, 0, 2],
      ['c', 1, 2, 5],
      ['d', 2, 5, 5.5],
    ]);
    expect(tl.duration).toBe(5.5);
  });

  it('srcToTimeline / timelineToSrc ไปกลับได้ และคืน null ในช่วงที่ตัด', () => {
    const c = tl.entries[1]!;
    expect(srcToTimeline(c, 30.5)).toBe(2.5);
    expect(srcToTimeline(c, 31.5)).toBeNull();
    expect(srcToTimeline(c, 33)).toBe(4);
    const back = timelineToSrc(tl, 4);
    expect(back?.entry.shotId).toBe('c');
    expect(back?.srcTime).toBe(33);
    expect(timelineToSrc(tl, 99)).toBeNull();
  });

  it('toFrameRange ปัดจากเวลาสะสม ไม่เกิด drift', () => {
    const fps = 30;
    let total = 0;
    let t = 0;
    for (let i = 0; i < 100; i++) {
      const r = toFrameRange(t, t + 1.017, fps);
      expect(r.from).toBe(total);
      total += r.durationInFrames;
      t += 1.017;
    }
    expect(total).toBe(Math.round(101.7 * fps));
  });
});
