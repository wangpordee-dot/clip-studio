/** ขั้นตอนของ pipeline ขั้น ② (ใช้ร่วมกัน server + หน้าเว็บ) */
export const PIPELINE_STEPS = [
  { id: 'probe', label: 'อ่านข้อมูลไฟล์' },
  { id: 'audio', label: 'ปรับเสียงพูดให้ดังเท่ากัน' },
  { id: 'proxy', label: 'ทำไฟล์พรีวิว 720p' },
  { id: 'silence', label: 'ตัดช่วงเงียบ' },
  { id: 'transcribe', label: 'ถอดเสียง' },
  { id: 'shots', label: 'แบ่งช็อต' },
] as const;

export type StepId = (typeof PIPELINE_STEPS)[number]['id'];
export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped';

export interface StepState {
  id: StepId;
  status: StepStatus;
  /** 0–1 */
  progress: number;
  /** ข้อความสั้นแสดงใต้ชื่อขั้น เช่น "คลิป 2/3 · 55 วิ" */
  detail?: string;
  startedAt?: number;
  finishedAt?: number;
  error?: { code: string; message: string; detail?: string };
}

export interface JobState {
  projectId: string;
  status: 'queued' | 'running' | 'done' | 'error';
  steps: StepState[];
  updatedAt: number;
}

export function initialSteps(): StepState[] {
  return PIPELINE_STEPS.map((s) => ({ id: s.id, status: 'pending', progress: 0 }));
}
