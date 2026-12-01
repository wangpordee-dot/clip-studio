/**
 * เพดาน digital zoom ตามความละเอียดต้นฉบับ (output 1080×1920)
 * กฎ: 4K ใช้ได้ถึง 2.0x, 1080p จำกัด 1.5x พร้อมเตือน
 */
import type { Probe } from './edl.ts';

export const OUTPUT = { width: 1080, height: 1920, fps: 30 } as const;

export interface ZoomLimit {
  maxScale: number;
  warnings: string[];
}

export function zoomLimitFor(probe: Pick<Probe, 'width' | 'height'>): ZoomLimit {
  const { width, height } = probe;
  const warnings: string[] = [];
  // ขนาดพื้นที่ที่ crop ได้เป็น 9:16 จากต้นฉบับ
  const cropH = width / height > 9 / 16 ? height : (width * 16) / 9;
  const shortSide = Math.min(width, height);

  let maxScale: number;
  if (shortSide >= 2160) maxScale = 2.0;
  else if (shortSide >= 1440) maxScale = 1.75;
  else maxScale = 1.5;

  if (shortSide < 2160) {
    warnings.push(
      `วิดีโอความละเอียด ${width}×${height} จำกัดการซูมไว้ที่ ${maxScale}x (ถ้าถ่าย 4K จะซูมได้ถึง 2.0x ภาพคมกว่า)`,
    );
  }
  if (cropH < OUTPUT.height * 0.75) {
    warnings.push('วิดีโอแนวนอน/ความละเอียดต่ำ: เมื่อครอปเป็นแนวตั้ง ภาพอาจไม่คม แนะนำถ่ายแนวตั้งหรือ 4K');
  }
  return { maxScale, warnings };
}

export function clampScale(scale: number, limit: ZoomLimit): number {
  return Math.min(Math.max(1, scale), limit.maxScale);
}
