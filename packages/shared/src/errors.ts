/** รหัส error ของระบบ + ข้อความภาษาไทยที่ผู้ใช้เข้าใจ */
export const ERROR_MESSAGES = {
  FFMPEG_NOT_FOUND: 'ไม่พบโปรแกรม FFmpeg ในเครื่อง — ติดตั้ง FFmpeg แล้วเปิดแอปใหม่ (ดูวิธีใน README)',
  PYTHON_NOT_FOUND: 'ไม่พบ Python สำหรับถอดเสียง — รันคำสั่ง npm run setup:py ก่อน',
  WHISPER_NOT_INSTALLED: 'ยังไม่ได้ติดตั้งตัวถอดเสียง (faster-whisper) — รันคำสั่ง npm run setup:py',
  WHISPER_MODEL_DOWNLOAD: 'ดาวน์โหลดโมเดลถอดเสียงไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต แล้วกด "ลองใหม่เฉพาะขั้นนี้"',
  TRANSCRIBE_FAILED: 'ถอดเสียงไม่สำเร็จ',
  PROBE_FAILED: 'อ่านไฟล์วิดีโอไม่ได้ — ไฟล์อาจเสียหายหรือไม่ใช่ไฟล์วิดีโอ',
  NO_VIDEO_STREAM: 'ไฟล์นี้ไม่มีภาพวิดีโอ',
  NO_AUDIO: 'คลิปนี้ไม่มีเสียง — ระบบตัดช่วงเงียบและถอดเสียงไม่ได้',
  PROXY_FAILED: 'สร้างไฟล์พรีวิวไม่สำเร็จ',
  AUDIO_FAILED: 'ปรับระดับเสียงไม่สำเร็จ',
  SILENCE_FAILED: 'ตรวจหาช่วงเงียบไม่สำเร็จ',
  UNSUPPORTED_FILE: 'ไม่รองรับไฟล์ประเภทนี้ — ใช้ได้เฉพาะ mp4 / mov (วิดีโอ) และ png / jpg (ภาพ)',
  NO_SOURCES: 'ยังไม่ได้อัปโหลดคลิป',
  PROJECT_NOT_FOUND: 'ไม่พบโปรเจกต์นี้',
  JOB_RUNNING: 'กำลังเจนอยู่ รอให้เสร็จก่อน',
  DISK_FULL: 'พื้นที่ดิสก์เต็ม — ลบไฟล์ที่ไม่ใช้แล้วลองใหม่',
  CANCELLED: 'ยกเลิกแล้ว',
  UNKNOWN: 'เกิดข้อผิดพลาดที่ไม่คาดคิด',
} as const;

export type ErrorCode = keyof typeof ERROR_MESSAGES;

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail?: string;
  constructor(code: ErrorCode, detail?: string) {
    super(ERROR_MESSAGES[code]);
    this.code = code;
    this.detail = detail;
  }
  toJSON() {
    return { code: this.code, message: this.message, detail: this.detail };
  }
}

export function toAppError(err: unknown): AppError {
  if (err instanceof AppError) return err;
  const msg = err instanceof Error ? err.message : String(err);
  if (/ENOSPC|No space left/i.test(msg)) return new AppError('DISK_FULL', msg);
  return new AppError('UNKNOWN', msg);
}
