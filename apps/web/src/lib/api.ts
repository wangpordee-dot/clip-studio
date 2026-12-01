import type { JobState, Project, ProjectStatus, StepId } from '@clip-studio/shared';

export type ProjectWithJob = Project & { editStyleId: string; job: JobState | null };

export interface ApiErrorBody {
  code: string;
  message: string;
  detail?: string;
}

export class ApiError extends Error {
  readonly code: string;
  readonly detail?: string;
  constructor(body: ApiErrorBody) {
    super(body.message);
    this.code = body.code;
    this.detail = body.detail;
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError({ code: 'NETWORK', message: 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ — ตรวจว่ายังรัน npm run dev อยู่' });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? { code: 'HTTP', message: `เกิดข้อผิดพลาด (${res.status})` });
  return data as T;
}

export const api = {
  health: () => req<Record<string, { ok: boolean; version?: string; message?: string }>>('GET', '/api/health'),
  listProjects: () =>
    req<{ projects: { id: string; title: string; status: ProjectStatus; updatedAt: string; sourceCount: number }[] }>(
      'GET',
      '/api/projects',
    ),
  createProject: (body: { title?: string; userBrief?: string; targetDurationSec?: number }) =>
    req<{ project: ProjectWithJob }>('POST', '/api/projects', body),
  getProject: (id: string) => req<{ project: ProjectWithJob }>('GET', `/api/projects/${id}`),
  patchProject: (id: string, body: { title?: string; userBrief?: string | null; targetDurationSec?: number | null }) =>
    req<{ project: ProjectWithJob }>('PATCH', `/api/projects/${id}`, body),
  deleteProject: (id: string) => req<{ ok: true }>('DELETE', `/api/projects/${id}`),
  deleteFile: (id: string, mediaId: string) => req<{ project: ProjectWithJob }>('DELETE', `/api/projects/${id}/files/${mediaId}`),
  generate: (id: string) => req<{ job: JobState }>('POST', `/api/projects/${id}/generate`),
  retry: (id: string, step: StepId) => req<{ job: JobState }>('POST', `/api/projects/${id}/retry`, { step }),
  cancel: (id: string) => req<{ ok: true }>('POST', `/api/projects/${id}/cancel`),
  proxyUrl: (id: string, mediaId: string) => `/api/projects/${id}/proxy/${mediaId}`,
  thumbUrl: (id: string, mediaId: string, t: number) => `/api/projects/${id}/thumb/${mediaId}?t=${t.toFixed(1)}`,
};

/** อัปโหลดไฟล์ทีละไฟล์พร้อมความคืบหน้า (XHR เพราะ fetch ยังไม่มี upload progress) */
export function uploadFile(
  projectId: string,
  role: 'source' | 'asset',
  file: File,
  onProgress: (p: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `/api/projects/${projectId}/files?role=${role}`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) return resolve();
      try {
        reject(new ApiError(JSON.parse(xhr.responseText).error));
      } catch {
        reject(new ApiError({ code: 'UPLOAD', message: `อัปโหลด ${file.name} ไม่สำเร็จ` }));
      }
    };
    xhr.onerror = () => reject(new ApiError({ code: 'NETWORK', message: `อัปโหลด ${file.name} ไม่สำเร็จ — การเชื่อมต่อขาด` }));
    const form = new FormData();
    form.append('file', file, file.name);
    xhr.send(form);
  });
}
