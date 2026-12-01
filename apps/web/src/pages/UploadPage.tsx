import { useEffect, useState } from 'react';
import { DropZone } from '../components/DropZone.tsx';
import { api, uploadFile, type ProjectWithJob } from '../lib/api.ts';
import { makeUrl, navigate, stepForStatus } from '../lib/router.ts';

interface Staged {
  key: string;
  file: File;
  progress: number;
}

const VIDEO_EXT = ['.mp4', '.mov', '.m4v'];
const ASSET_EXT = [...VIDEO_EXT, '.png', '.jpg', '.jpeg', '.webp'];

const fmtSize = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${Math.round(b / 1e6)} MB`);
const STATUS_TH: Record<string, string> = {
  draft: 'ร่าง',
  uploaded: 'อัปโหลดแล้ว',
  generating: 'กำลังเจน',
  review: 'รอตรวจ',
  rendering: 'กำลังเรนเดอร์',
  done: 'เสร็จแล้ว',
  error: 'มีข้อผิดพลาด',
};

export function UploadPage({ projectId }: { projectId?: string }) {
  const [project, setProject] = useState<ProjectWithJob | null>(null);
  const [sources, setSources] = useState<Staged[]>([]);
  const [assets, setAssets] = useState<Staged[]>([]);
  const [brief, setBrief] = useState('');
  const [target, setTarget] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<Awaited<ReturnType<typeof api.listProjects>>['projects']>([]);

  useEffect(() => {
    api.listProjects().then((r) => setRecent(r.projects)).catch(() => {});
    if (projectId) {
      api
        .getProject(projectId)
        .then(({ project }) => {
          setProject(project);
          setBrief(project.userBrief ?? '');
          setTarget(project.targetDurationSec ? String(project.targetDurationSec) : '');
        })
        .catch((e: Error) => setError(e.message));
    }
  }, [projectId]);

  const stage = (set: typeof setSources) => (files: File[]) =>
    set((prev) => [...prev, ...files.map((file) => ({ key: `${file.name}-${file.size}-${Math.random()}`, file, progress: 0 }))]);

  const reject = (names: string[]) => setError(`ไม่รองรับไฟล์: ${names.join(', ')} — ใช้ได้เฉพาะ mp4 / mov และภาพ png / jpg`);

  const existingSources = project?.sources ?? [];
  const canGenerate = !busy && existingSources.length + sources.length > 0;

  async function generate() {
    setBusy(true);
    setError(null);
    try {
      const targetSec = target ? Number(target) : undefined;
      let p = project;
      if (!p) p = (await api.createProject({ userBrief: brief || undefined, targetDurationSec: targetSec })).project;
      else p = (await api.patchProject(p.id, { userBrief: brief || null, targetDurationSec: targetSec ?? null })).project;
      setProject(p);
      const id = p.id;

      for (const [list, set, role] of [
        [sources, setSources, 'source'],
        [assets, setAssets, 'asset'],
      ] as const) {
        for (const s of list) {
          await uploadFile(id, role, s.file, (progress) =>
            set((prev) => prev.map((x) => (x.key === s.key ? { ...x, progress } : x))),
          );
          set((prev) => prev.filter((x) => x.key !== s.key));
        }
      }
      await api.generate(id);
      navigate(makeUrl(id, 'generate'));
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  async function removeExisting(mediaId: string) {
    if (!project) return;
    try {
      setProject((await api.deleteFile(project.id, mediaId)).project);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const fileRow = (name: string, sub: string, onRemove?: () => void, progress?: number) => (
    <li key={name + sub} className="flex items-center gap-3 rounded-lg bg-zinc-50 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1 truncate">{name}</span>
      <span className="text-xs text-zinc-500">{sub}</span>
      {progress !== undefined && progress > 0 && (
        <span className="w-20 overflow-hidden rounded-full bg-zinc-200">
          <span className="block h-1.5 bg-accent" style={{ width: `${progress * 100}%` }} />
        </span>
      )}
      {onRemove && !busy && (
        <button onClick={onRemove} className="text-zinc-400 hover:text-red-500" aria-label="ลบ">
          ✕
        </button>
      )}
    </li>
  );

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-5 p-6">
      <h1 className="text-2xl font-bold">อัปโหลดคลิป + ภาพ</h1>

      <DropZone
        accept="video/mp4,video/quicktime,.mov,.mp4,.m4v"
        extensions={VIDEO_EXT}
        onFiles={stage(setSources)}
        onReject={reject}
        title="🎥 คลิปดิบ (พูดหน้ากล้อง)"
        hint="ลากไฟล์มาวาง หรือคลิกเพื่อเลือก · ได้หลายไฟล์ (คนละสถานที่/คนละเทค) · mp4 / mov"
      >
        {(existingSources.length > 0 || sources.length > 0) && (
          <ul className="mt-3 flex flex-col gap-1.5">
            {existingSources.map((s) =>
              fileRow(
                s.filename,
                s.probe ? `${Math.round(s.probe.durationSec)} วิ · ${s.probe.width}×${s.probe.height}` : 'อัปโหลดแล้ว',
                () => removeExisting(s.id),
              ),
            )}
            {sources.map((s) =>
              fileRow(s.file.name, fmtSize(s.file.size), () => setSources((p) => p.filter((x) => x.key !== s.key)), s.progress),
            )}
          </ul>
        )}
      </DropZone>

      <DropZone
        accept="image/png,image/jpeg,image/webp,video/mp4,video/quicktime"
        extensions={ASSET_EXT}
        onFiles={stage(setAssets)}
        onReject={reject}
        title="🖼️ ภาพ/คลิปประกอบ (ไม่บังคับ)"
        hint="png / jpg / mp4 — ใช้เป็น B-roll หรือ insert"
      >
        {((project?.assets.length ?? 0) > 0 || assets.length > 0) && (
          <ul className="mt-3 flex flex-col gap-1.5">
            {project?.assets.map((a) => fileRow(a.filename, a.kind === 'image' ? 'ภาพ' : 'วิดีโอ', () => removeExisting(a.id)))}
            {assets.map((s) =>
              fileRow(s.file.name, fmtSize(s.file.size), () => setAssets((p) => p.filter((x) => x.key !== s.key)), s.progress),
            )}
          </ul>
        )}
      </DropZone>

      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">บอก Claude เพิ่ม (ไม่บังคับ)</span>
        <textarea
          value={brief}
          onChange={(e) => setBrief(e.target.value)}
          rows={3}
          placeholder="เช่น อยากได้โทนสนุก ตัดให้สั้นราว 45 วิ เน้นช่วงสอน"
          className="rounded-xl border border-zinc-300 bg-white px-3 py-2 outline-none focus:border-accent"
        />
        <span className="text-xs text-zinc-400">Phase 1 ยังไม่ส่งให้ Claude — จะใช้ตั้งแต่ Phase 2</span>
      </label>

      <div className="flex flex-wrap items-end gap-4">
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">สไตล์การตัด</span>
          <select disabled className="rounded-xl border border-zinc-300 bg-white px-3 py-2">
            <option>Vlog Energy</option>
          </select>
        </label>
        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-medium">ความยาวเป้าหมาย (วิ)</span>
          <input
            type="number"
            min={10}
            max={600}
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            placeholder="60–90"
            className="w-32 rounded-xl border border-zinc-300 bg-white px-3 py-2 outline-none focus:border-accent"
          />
        </label>
        <button
          onClick={generate}
          disabled={!canGenerate}
          className="ml-auto rounded-xl bg-accent px-6 py-3 font-semibold text-white shadow-sm transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {busy ? 'กำลังอัปโหลด…' : 'เจนให้ทั้งคลิป'}
        </button>
      </div>

      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>}

      {recent.filter((r) => r.id !== projectId).length > 0 && (
        <section className="mt-4">
          <h2 className="mb-2 text-sm font-semibold text-zinc-500">ทำต่อ</h2>
          <ul className="flex flex-col gap-1.5">
            {recent
              .filter((r) => r.id !== projectId)
              .map((r) => (
                <li key={r.id}>
                  <a
                    href={makeUrl(r.id, stepForStatus(r.status))}
                    className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white px-4 py-2.5 text-sm hover:border-accent"
                  >
                    <span className="flex-1 font-medium">{r.title}</span>
                    <span className="text-xs text-zinc-500">{r.sourceCount} คลิป</span>
                    <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs">{STATUS_TH[r.status] ?? r.status}</span>
                  </a>
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
