import { describe, expect, it } from 'vitest';
import { parseSilenceDetect, speechRanges } from '../src/silence.ts';

const STDERR = `
Input #0, mov,mp4,m4a,3gp,3g2,mj2, from 'in.mp4':
[silencedetect @ 0x55d5c8a4c0] silence_start: -0.0213
[silencedetect @ 0x55d5c8a4c0] silence_end: 1.2 | silence_duration: 1.2213
size=N/A time=00:00:05.00 bitrate=N/A speed= 120x
[silencedetect @ 0x55d5c8a4c0] silence_start: 3.5
[silencedetect @ 0x55d5c8a4c0] silence_end: 4.25 | silence_duration: 0.75
[silencedetect @ 0x55d5c8a4c0] silence_start: 9.1
`;

describe('parseSilenceDetect', () => {
  it('อ่านช่วงเงียบ, clamp ค่าติดลบ, ปิดช่วงท้ายไฟล์', () => {
    expect(parseSilenceDetect(STDERR, 10)).toEqual([
      { start: 0, end: 1.2 },
      { start: 3.5, end: 4.25 },
      { start: 9.1, end: 10 },
    ]);
  });

  it('รองรับ CRLF (Windows) และไม่มีช่วงเงียบเลย', () => {
    const crlf = '[silencedetect @ 0x1] silence_start: 2\r\n[silencedetect @ 0x1] silence_end: 3 | silence_duration: 1\r\n';
    expect(parseSilenceDetect(crlf, 5)).toEqual([{ start: 2, end: 3 }]);
    expect(parseSilenceDetect('no silence here', 5)).toEqual([]);
  });

  it('end เกินความยาวไฟล์ถูก clamp', () => {
    const s = '[silencedetect @ 0x1] silence_start: 4\n[silencedetect @ 0x1] silence_end: 5.02 | silence_duration: 1.02';
    expect(parseSilenceDetect(s, 5)).toEqual([{ start: 4, end: 5 }]);
  });
});

describe('speechRanges', () => {
  it('ส่วนกลับของช่วงเงียบ + padding', () => {
    const silences = [
      { start: 0, end: 1.2 },
      { start: 3.5, end: 4.25 },
      { start: 9.1, end: 10 },
    ];
    expect(speechRanges(silences, 10, { paddingSec: 0.05 })).toEqual([
      { start: 1.15, end: 3.55 },
      { start: 4.2, end: 9.15 },
    ]);
  });

  it('padding ที่ทำให้ช่วงชนกันถูกรวม และทิ้งช่วงพูดสั้นเกิน', () => {
    const silences = [
      { start: 1, end: 1.05 },
      { start: 2, end: 2.08 },
      { start: 2.12, end: 3 },
    ];
    // 2.08–2.12 สั้นกว่า minSpeech 0.15 → ทิ้ง; 0–1 กับ 1.05–2 รวมกันเพราะ padding
    expect(speechRanges(silences, 4, { paddingSec: 0.05 })).toEqual([
      { start: 0, end: 2.05 },
      { start: 2.95, end: 4 },
    ]);
  });

  it('ไม่มีช่วงเงียบ = ทั้งไฟล์คือช่วงพูด', () => {
    expect(speechRanges([], 7.5, { paddingSec: 0.05 })).toEqual([{ start: 0, end: 7.5 }]);
  });
});
