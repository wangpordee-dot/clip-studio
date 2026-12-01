import { useEffect, useState } from 'react';
import { PIPELINE_STEPS, type JobState, type StepState } from '@clip-studio/shared';
import { api } from '../lib/api.ts';
import { makeUrl, navigate } from '../lib/router.ts';

const fmtSec = (ms: number) => (ms < 60_000 ? `${(ms / 1000).toFixed(1)} วิ` : `${Math.floor(ms / 60_000)} นาที ${Math.round((ms % 60_000) / 1000)} วิ`);

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [active]);
  return now;
}

export function GeneratePage({ projectId }: { projectId: string }) {
  // undefined = กำลังโหลด, null = ยังไม่เคยเจน
  const [job, setJob] = useState<JobState | null | undefined>(undefined);
  const [connError, setConnError] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [showDetail, setShowDetail] = useState(false);

  useEffect(() => {
    const es = new EventSource(`/api/projects/${projectId}/events`);
    es.addEventListener('job', (e) => {
      setConnError(false);
      setJob(JSON.parse((e as MessageEvent).data));
    });
    es.onerror = () => setConnError(true);
    return () => es.close();
  }, [projectId]);

  // เสร็จแล้วพาไปขั้น ③ อัตโนมัติ
  useEffect(() => {
    if (job?.status !== 'done') return;
    const t = setTimeout(() => navigate(makeUrl(projectId, 'review')), 900);
    return () => clearTimeout(t);
  }, [job?.status, projectId]);

  const running = job?.status === 'running' || job?.status === 'queued';
  const now = useNow(running);
  const failed = job?.steps.find((s) => s.status === 'error');

  const act = async (fn: () => Promise<unknown>) => {
    setActionError(null);
    try {
      await fn();
    } catch (e) {
      setActionError((e as Error).message);
    }
  };

  const elapsed = (s: StepState) =>
    s.startedAt ? fmtSec((s.finishedAt ?? (s.status === 'running' ? now : s.startedAt)) - s.startedAt) : '';

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5 p-6">
      <div className="flex items-baseline justify-between">
        <h1 className="text-2xl font-bold">{job?.status === 'done' ? 'เจนเสร็จแล้ว 🎉' : 'กำลังเจนให้'}</h1>
        {running && (
          <button onClick={() => act(() => api.cancel(projectId))} className="text-sm text-zinc-500 hover:text-red-600">
            ยกเลิก
          </button>
        )}
      </div>

      {connError && <p className="text-sm text-amber-700">ขาดการเชื่อมต่อกับเซิร์ฟเวอร์ — กำลังเชื่อมต่อใหม่…</p>}
      {job === undefined && !connError && <p className="text-sm text-zinc-500">กำลังโหลด…</p>}
      {job === null && !connError && (
        <button onClick={() => act(() => api.generate(projectId))} className="self-start rounded-xl bg-accent px-5 py-2.5 font-semibold text-white">
          เริ่มเจน
        </button>
      )}

      {job && (
        <ol className="flex flex-col gap-2">
          {job.steps.map((s) => {
            const label = PIPELINE_STEPS.find((p) => p.id === s.id)?.label ?? s.id;
            return (
              <li
                key={s.id}
                className={`rounded-xl border bg-white px-4 py-3 ${
                  s.status === 'error' ? 'border-red-300' : s.status === 'running' ? 'border-accent' : 'border-zinc-200'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-5 text-center">
                    {s.status === 'done' && '✅'}
                    {s.status === 'running' && <span className="inline-block size-3 animate-pulse rounded-full bg-accent" />}
                    {s.status === 'error' && '⚠️'}
                    {s.status === 'pending' && <span className="inline-block size-2 rounded-full bg-zinc-300" />}
                  </span>
                  <span className={`flex-1 font-medium ${s.status === 'pending' ? 'text-zinc-400' : ''}`}>
                    {label}
                    {s.detail && <span className="font-normal text-zinc-500"> · {s.detail}</span>}
                  </span>
                  <span className="text-xs tabular-nums text-zinc-400">{elapsed(s)}</span>
                </div>
                {s.status === 'running' && (
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-100">
                    <div className="h-full bg-accent transition-all" style={{ width: `${Math.round(s.progress * 100)}%` }} />
                  </div>
                )}
                {s.status === 'error' && s.error && (
                  <div className="mt-2 flex flex-col gap-2 text-sm">
                    <p className="text-red-700">{s.error.message}</p>
                    {s.error.detail && (
                      <>
                        <button onClick={() => setShowDetail((v) => !v)} className="self-start text-xs text-zinc-500 underline">
                          {showDetail ? 'ซ่อนรายละเอียด' : 'ดูรายละเอียด (สำหรับแจ้งปัญหา)'}
                        </button>
                        {showDetail && (
                          <pre className="max-h-48 overflow-auto rounded-lg bg-zinc-900 p-3 text-xs whitespace-pre-wrap text-zinc-100">
                            {s.error.detail}
                          </pre>
                        )}
                      </>
                    )}
                    <button
                      onClick={() => act(() => api.retry(projectId, s.id))}
                      className="self-start rounded-lg bg-ink px-4 py-1.5 text-sm font-medium text-white"
                    >
                      ลองใหม่เฉพาะขั้นนี้
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {failed && (
        <a href={makeUrl(projectId, 'upload')} className="text-sm text-zinc-500 underline">
          ← กลับไปแก้ไฟล์ที่อัปโหลด
        </a>
      )}
      {actionError && <p className="text-sm text-red-700">{actionError}</p>}
    </div>
  );
}
