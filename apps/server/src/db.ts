import { mkdirSync } from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import {
  EdlSchema,
  type Edl,
  type JobState,
  type Probe,
  type Project,
  type ProjectStatus,
} from '@clip-studio/shared';
import { config } from './config.ts';

mkdirSync(config.dataDir, { recursive: true });
export const db = new Database(path.join(config.dataDir, 'clip-studio.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  brand_kit_id TEXT,
  edit_style_id TEXT NOT NULL DEFAULT 'vlog-energy',
  user_brief TEXT,
  target_sec REAL,
  edl TEXT,
  job TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('source', 'asset')),
  kind TEXT NOT NULL CHECK (kind IN ('video', 'image')),
  ord INTEGER NOT NULL,
  filename TEXT NOT NULL,
  stored_path TEXT NOT NULL,
  probe TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS media_project ON media(project_id, role, ord);
`);

interface ProjectRow {
  id: string;
  title: string;
  status: ProjectStatus;
  brand_kit_id: string | null;
  edit_style_id: string;
  user_brief: string | null;
  target_sec: number | null;
  edl: string | null;
  job: string | null;
  created_at: string;
  updated_at: string;
}

export interface MediaRow {
  id: string;
  project_id: string;
  role: 'source' | 'asset';
  kind: 'video' | 'image';
  ord: number;
  filename: string;
  /** path สัมพัทธ์กับโฟลเดอร์โปรเจกต์ */
  stored_path: string;
  probe: string | null;
  created_at: string;
}

const now = () => new Date().toISOString();

export function createProject(p: {
  id: string;
  title: string;
  userBrief?: string;
  targetDurationSec?: number;
  brandKitId?: string;
  editStyleId?: string;
}) {
  const t = now();
  db.prepare(
    `INSERT INTO projects (id, title, status, brand_kit_id, edit_style_id, user_brief, target_sec, created_at, updated_at)
     VALUES (?, ?, 'draft', ?, ?, ?, ?, ?, ?)`,
  ).run(p.id, p.title, p.brandKitId ?? null, p.editStyleId ?? 'vlog-energy', p.userBrief ?? null, p.targetDurationSec ?? null, t, t);
}

export function updateProject(
  id: string,
  patch: Partial<{ title: string; status: ProjectStatus; userBrief: string | null; targetDurationSec: number | null; brandKitId: string | null; editStyleId: string }>,
) {
  const cols: Record<string, string> = {
    title: 'title',
    status: 'status',
    userBrief: 'user_brief',
    targetDurationSec: 'target_sec',
    brandKitId: 'brand_kit_id',
    editStyleId: 'edit_style_id',
  };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (v === undefined || !cols[k]) continue;
    sets.push(`${cols[k]} = ?`);
    vals.push(v);
  }
  if (!sets.length) return;
  sets.push('updated_at = ?');
  vals.push(now(), id);
  db.prepare(`UPDATE projects SET ${sets.join(', ')} WHERE id = ?`).run(...vals);
}

export function saveEdl(id: string, edl: Edl) {
  const valid = EdlSchema.parse(edl);
  db.prepare('UPDATE projects SET edl = ?, updated_at = ? WHERE id = ?').run(JSON.stringify(valid), now(), id);
}

export function saveJob(id: string, job: JobState) {
  db.prepare('UPDATE projects SET job = ? WHERE id = ?').run(JSON.stringify(job), id);
}

export function getProjectRow(id: string): ProjectRow | undefined {
  return db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
}

export function getJob(id: string): JobState | null {
  const row = getProjectRow(id);
  return row?.job ? (JSON.parse(row.job) as JobState) : null;
}

export function listMedia(projectId: string, role?: 'source' | 'asset'): MediaRow[] {
  return role
    ? (db.prepare('SELECT * FROM media WHERE project_id = ? AND role = ? ORDER BY ord').all(projectId, role) as MediaRow[])
    : (db.prepare('SELECT * FROM media WHERE project_id = ? ORDER BY role, ord').all(projectId) as MediaRow[]);
}

export function insertMedia(m: Omit<MediaRow, 'created_at' | 'ord' | 'probe'>) {
  const { n } = db
    .prepare('SELECT COUNT(*) AS n FROM media WHERE project_id = ? AND role = ?')
    .get(m.project_id, m.role) as { n: number };
  db.prepare(
    `INSERT INTO media (id, project_id, role, kind, ord, filename, stored_path, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(m.id, m.project_id, m.role, m.kind, n, m.filename, m.stored_path, now());
}

export function deleteMedia(projectId: string, mediaId: string): MediaRow | undefined {
  const row = db.prepare('SELECT * FROM media WHERE id = ? AND project_id = ?').get(mediaId, projectId) as MediaRow | undefined;
  if (row) db.prepare('DELETE FROM media WHERE id = ?').run(mediaId);
  return row;
}

export function setMediaProbe(id: string, probe: Probe) {
  db.prepare('UPDATE media SET probe = ? WHERE id = ?').run(JSON.stringify(probe), id);
}

export function getProject(id: string): (Project & { editStyleId: string; job: JobState | null }) | null {
  const row = getProjectRow(id);
  if (!row) return null;
  const media = listMedia(id);
  const probeOf = (m: MediaRow) => (m.probe ? (JSON.parse(m.probe) as Probe) : undefined);
  return {
    id: row.id,
    title: row.title,
    status: row.status,
    brandKitId: row.brand_kit_id ?? undefined,
    editStyleId: row.edit_style_id,
    userBrief: row.user_brief ?? undefined,
    targetDurationSec: row.target_sec ?? undefined,
    sources: media
      .filter((m) => m.role === 'source')
      .map((m) => ({ id: m.id, order: m.ord, filename: m.filename, probe: probeOf(m) })),
    assets: media
      .filter((m) => m.role === 'asset')
      .map((m) => ({ id: m.id, filename: m.filename, kind: m.kind, probe: probeOf(m) })),
    edl: row.edl ? EdlSchema.parse(JSON.parse(row.edl)) : undefined,
    job: row.job ? (JSON.parse(row.job) as JobState) : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listRecentProjects(limit = 20) {
  return db
    .prepare(
      `SELECT p.id, p.title, p.status, p.updated_at AS updatedAt,
        (SELECT COUNT(*) FROM media m WHERE m.project_id = p.id AND m.role = 'source') AS sourceCount
       FROM projects p ORDER BY p.updated_at DESC LIMIT ?`,
    )
    .all(limit) as { id: string; title: string; status: ProjectStatus; updatedAt: string; sourceCount: number }[];
}

/** งานที่ค้างตอนปิดแอป → ทำเครื่องหมายว่าพัง ให้ผู้ใช้กดลองใหม่ได้ */
export function recoverInterruptedJobs() {
  const rows = db.prepare(`SELECT id, job FROM projects WHERE status = 'generating'`).all() as { id: string; job: string | null }[];
  for (const r of rows) {
    const job = r.job ? (JSON.parse(r.job) as JobState) : null;
    if (job) {
      for (const s of job.steps) {
        if (s.status === 'running') {
          s.status = 'error';
          s.error = { code: 'CANCELLED', message: 'แอปถูกปิดระหว่างทำงาน — กด "ลองใหม่เฉพาะขั้นนี้"' };
        }
      }
      job.status = 'error';
      saveJob(r.id, job);
    }
    updateProject(r.id, { status: 'error' });
  }
}
