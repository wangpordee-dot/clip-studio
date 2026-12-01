/**
 * ③ ตรวจทีละช็อต — Phase 1: รายการช็อต (แบ่งตามช่วงเงียบ) + พรีวิวด้วย <video> ธรรมดา
 * Phase 3 จะเปลี่ยนพรีวิวเป็น Remotion Player พร้อม approve/ตัด/undo/สั่ง Claude
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildTimeline, formatTime, shotDuration, type Shot } from '@clip-studio/shared';
import { api, type ProjectWithJob } from '../lib/api.ts';

const shotText = (s: Shot) => s.transcript.map((w) => w.text).join('').trim();

export function ReviewPage({ projectId }: { projectId: string }) {
  const [project, setProject] = useState<ProjectWithJob | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [playAll, setPlayAll] = useState(false);
  const video = useRef<HTMLVideoElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const endAt = useRef<number | null>(null);

  useEffect(() => {
    api
      .getProject(projectId)
      .then((r) => setProject(r.project))
      .catch((e: Error) => setError(e.message));
  }, [projectId]);

  const shots = useMemo(() => project?.edl?.shots ?? [], [project]);
  const timeline = useMemo(() => buildTimeline(shots), [shots]);
  const sourceName = useMemo(
    () => Object.fromEntries((project?.sources ?? []).map((s) => [s.id, s.filename])),
    [project],
  );
  const rawTotal = (project?.sources ?? []).reduce((sum, s) => sum + (s.probe?.durationSec ?? 0), 0);
  const tlStart = useMemo(() => Object.fromEntries(timeline.entries.map((e) => [e.shotId, e.timelineStart])), [timeline]);

  /** เล่นช็อตที่ index (สลับไฟล์ต้นฉบับให้ถ้าจำเป็น) */
  const playShot = useCallback(
    (i: number, autoplay: boolean) => {
      const v = video.current;
      const s = shots[i];
      if (!v || !s) return;
      const url = api.proxyUrl(projectId, s.sourceId);
      const start = () => {
        v.currentTime = s.srcStart;
        endAt.current = s.srcEnd;
        if (autoplay) void v.play().catch(() => {});
      };
      if (!v.src.endsWith(url)) {
        v.src = url;
        v.addEventListener('loadedmetadata', start, { once: true });
      } else start();
    },
    [shots, projectId],
  );

  const select = useCallback(
    (i: number, autoplay = false) => {
      const clamped = Math.max(0, Math.min(shots.length - 1, i));
      setSel(clamped);
      playShot(clamped, autoplay);
      listRef.current?.querySelector(`[data-i="${clamped}"]`)?.scrollIntoView({ block: 'nearest' });
    },
    [shots.length, playShot],
  );

  useEffect(() => {
    if (shots.length) playShot(0, false);
  }, [shots.length, playShot]);

  // หยุดเมื่อถึงท้ายช็อต (หรือข้ามไปช็อตที่เก็บไว้ถัดไป ถ้าเล่นทั้งคลิป)
  useEffect(() => {
    let raf = 0;
    const tick = () => {
      const v = video.current;
      if (v && !v.paused && endAt.current !== null && v.currentTime >= endAt.current - 0.02) {
        if (playAll) {
          const next = shots.findIndex((s, i) => i > sel && s.keep);
          if (next >= 0) select(next, true);
          else {
            v.pause();
            setPlayAll(false);
          }
        } else v.pause();
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playAll, sel, shots, select]);

  // คีย์ลัด: Space เล่น/หยุด, J/K ช็อตก่อน/ถัดไป
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest('input, textarea')) return;
      if (e.key === ' ') {
        e.preventDefault();
        const v = video.current;
        if (!v) return;
        if (v.paused) {
          if (endAt.current !== null && v.currentTime >= endAt.current - 0.05) playShot(sel, true);
          else void v.play();
        } else v.pause();
      } else if (e.key === 'j' || e.key === 'J') select(sel - 1, true);
      else if (e.key === 'k' || e.key === 'K') select(sel + 1, true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sel, select, playShot]);

  if (error) return <p className="p-6 text-red-700">{error}</p>;
  if (!project) return <p className="p-6 text-zinc-500">กำลังโหลด…</p>;
  if (!project.edl) return <p className="p-6 text-zinc-500">ยังไม่มีรายการช็อต — กลับไปขั้น ② เจนให้ก่อน</p>;

  const cur = shots[sel];

  return (
    <div className="flex h-full min-h-0">
      {/* ซ้าย: รายการช็อต */}
      <section className="flex w-[420px] shrink-0 flex-col border-r border-zinc-200 bg-white">
        <header className="border-b border-zinc-200 px-4 py-3 text-sm">
          <div className="font-semibold">
            {timeline.entries.length} ช็อต · ยาวรวม {formatTime(timeline.duration)}
          </div>
          <div className="text-xs text-zinc-500">
            จากคลิปดิบ {project.sources.length} ไฟล์ รวม {formatTime(rawTotal)} · ตัดเงียบออก{' '}
            {Math.round(rawTotal - timeline.duration)} วิ
          </div>
        </header>
        <ul ref={listRef} className="min-h-0 flex-1 overflow-auto p-2">
          {shots.map((s, i) => (
            <li key={s.id} data-i={i}>
              <button
                onClick={() => select(i, true)}
                className={`mb-1.5 flex w-full gap-3 rounded-xl border p-2 text-left transition ${
                  i === sel ? 'border-accent bg-accent-soft/50' : 'border-transparent hover:bg-zinc-50'
                } ${s.keep ? '' : 'opacity-45'}`}
              >
                <img
                  src={api.thumbUrl(projectId, s.sourceId, (s.srcStart + s.srcEnd) / 2)}
                  alt=""
                  loading="lazy"
                  className="h-20 w-[45px] shrink-0 rounded-md bg-zinc-200 object-cover"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span className="font-semibold text-ink">#{i + 1}</span>
                    {s.keep ? <span>{formatTime(tlStart[s.id] ?? 0)}</span> : <span className="text-red-600">ตัดทิ้ง</span>}
                    <span>· {shotDuration(s).toFixed(1)} วิ</span>
                    {project.sources.length > 1 && <span className="truncate">· {sourceName[s.sourceId]}</span>}
                  </div>
                  <p className="mt-0.5 line-clamp-2 text-sm">{shotText(s) || <em className="text-zinc-400">{s.notes ?? '—'}</em>}</p>
                </div>
              </button>
            </li>
          ))}
        </ul>
      </section>

      {/* กลาง: พรีวิว */}
      <section className="flex min-w-0 flex-1 flex-col items-center gap-3 overflow-auto bg-zinc-100 p-6">
        <div className="aspect-[9/16] h-[min(70vh,720px)] overflow-hidden rounded-2xl bg-black shadow-lg">
          <video
            ref={video}
            className="size-full object-cover"
            playsInline
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
          />
        </div>
        {cur && <p className="max-w-md text-center text-sm">{shotText(cur) || <em className="text-zinc-400">ไม่มีคำพูด</em>}</p>}
        <div className="flex gap-2">
          <button onClick={() => select(sel - 1, true)} className="rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm">
            ← ก่อนหน้า (J)
          </button>
          <button
            onClick={() => (playing ? video.current?.pause() : playShot(sel, true))}
            className="rounded-lg bg-ink px-4 py-1.5 text-sm font-medium text-white"
          >
            {playing ? 'หยุด' : 'เล่นช็อตนี้'} (Space)
          </button>
          <button onClick={() => select(sel + 1, true)} className="rounded-lg bg-white px-3 py-1.5 text-sm shadow-sm">
            ถัดไป (K) →
          </button>
          <button
            onClick={() => {
              setPlayAll(true);
              const first = shots.findIndex((s) => s.keep);
              select(first >= 0 ? first : 0, true);
            }}
            className="rounded-lg bg-accent px-4 py-1.5 text-sm font-medium text-white"
          >
            ▶ ดู Preview ทั้งคลิป
          </button>
        </div>
        <p className="text-xs text-zinc-500">
          Phase 1: พรีวิวแบบตัดต่อเนื่อง (ยังไม่มีข้อความ/zoom) · Phase 3 จะเพิ่ม approve, ตัดช็อต, undo และ "สั่งให้ Claude"
        </p>
      </section>
    </div>
  );
}
