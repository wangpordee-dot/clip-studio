import { createWriteStream, existsSync, mkdirSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { nanoid } from 'nanoid';
import { z } from 'zod';
import { AppError, PIPELINE_STEPS, toAppError, type JobState, type StepId } from '@clip-studio/shared';
import { projectPaths, projectsDir } from './config.ts';
import {
  createProject,
  deleteMedia,
  getProject,
  getProjectRow,
  insertMedia,
  listRecentProjects,
  updateProject,
} from './db.ts';
import { jobs } from './jobs.ts';
import { makeThumb } from './media.ts';
import { checkDeps } from './health.ts';

const VIDEO_EXT = new Set(['.mp4', '.mov', '.m4v']);
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp']);

const CreateBody = z.object({
  title: z.string().trim().max(200).optional(),
  userBrief: z.string().max(4000).optional(),
  targetDurationSec: z.number().positive().max(600).optional(),
  editStyleId: z.string().max(64).optional(),
});

const PatchBody = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  userBrief: z.string().max(4000).nullable().optional(),
  targetDurationSec: z.number().positive().max(600).nullable().optional(),
  editStyleId: z.string().max(64).optional(),
});

function sendError(reply: FastifyReply, err: unknown) {
  const e = toAppError(err);
  const status =
    e.code === 'PROJECT_NOT_FOUND' ? 404 : e.code === 'JOB_RUNNING' ? 409 : e.code === 'UNKNOWN' || e.code === 'DISK_FULL' ? 500 : 400;
  if (status === 500) reply.log.error(err);
  return reply.status(status).send({ error: e.toJSON() });
}

function requireProject(id: string) {
  if (!getProjectRow(id)) throw new AppError('PROJECT_NOT_FOUND');
}

export async function registerRoutes(app: FastifyInstance) {
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof z.ZodError) {
      return reply.status(400).send({ error: { code: 'BAD_REQUEST', message: 'ข้อมูลที่ส่งมาไม่ถูกต้อง', detail: err.message } });
    }
    return sendError(reply, err);
  });

  app.get('/api/health', async () => checkDeps());

  app.get('/api/projects', async () => ({ projects: listRecentProjects() }));

  app.post('/api/projects', async (req) => {
    const body = CreateBody.parse(req.body ?? {});
    const id = nanoid(10);
    const title = body.title || `คลิป ${new Date().toLocaleDateString('th-TH', { day: 'numeric', month: 'short' })}`;
    createProject({ id, ...body, title });
    mkdirSync(projectPaths(id).root, { recursive: true });
    return { project: getProject(id) };
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id', async (req) => {
    const p = getProject(req.params.id);
    if (!p) throw new AppError('PROJECT_NOT_FOUND');
    return { project: { ...p, job: jobs.get(p.id) } };
  });

  app.patch<{ Params: { id: string } }>('/api/projects/:id', async (req) => {
    requireProject(req.params.id);
    updateProject(req.params.id, PatchBody.parse(req.body ?? {}));
    return { project: getProject(req.params.id) };
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id', async (req) => {
    const { id } = req.params;
    requireProject(id);
    if (jobs.isBusy(id)) throw new AppError('JOB_RUNNING');
    const { db } = await import('./db.ts');
    db.prepare('DELETE FROM projects WHERE id = ?').run(id);
    rmSync(projectPaths(id).root, { recursive: true, force: true });
    return { ok: true };
  });

  /** อัปโหลดไฟล์ (stream ลงดิสก์ตรง ๆ ไม่โหลดเข้า RAM) — role=source คลิปหลัก, role=asset ภาพ/คลิปประกอบ */
  app.post<{ Params: { id: string }; Querystring: { role?: string } }>('/api/projects/:id/files', async (req) => {
    const { id } = req.params;
    requireProject(id);
    if (jobs.isBusy(id)) throw new AppError('JOB_RUNNING');
    const role = req.query.role === 'asset' ? 'asset' : 'source';
    const paths = projectPaths(id);
    const added: string[] = [];
    for await (const part of req.files()) {
      const ext = path.extname(part.filename).toLowerCase();
      const isVideo = VIDEO_EXT.has(ext);
      const isImage = IMAGE_EXT.has(ext);
      if (!isVideo && !(isImage && role === 'asset')) {
        part.file.resume();
        throw new AppError('UNSUPPORTED_FILE', part.filename);
      }
      const mediaId = nanoid(8);
      const dir = role === 'source' ? paths.sourcesDir : paths.assetsDir;
      mkdirSync(dir, { recursive: true });
      const dest = path.join(dir, `${mediaId}${ext}`);
      try {
        await pipeline(part.file, createWriteStream(dest));
      } catch (e) {
        rmSync(dest, { force: true });
        throw e;
      }
      insertMedia({
        id: mediaId,
        project_id: id,
        role,
        kind: isVideo ? 'video' : 'image',
        filename: part.filename,
        stored_path: path.relative(paths.root, dest).split(path.sep).join('/'),
      });
      added.push(mediaId);
    }
    updateProject(id, { status: 'uploaded' });
    return { added, project: getProject(id) };
  });

  app.delete<{ Params: { id: string; mediaId: string } }>('/api/projects/:id/files/:mediaId', async (req) => {
    const { id, mediaId } = req.params;
    requireProject(id);
    if (jobs.isBusy(id)) throw new AppError('JOB_RUNNING');
    const row = deleteMedia(id, mediaId);
    if (row) rmSync(path.join(projectPaths(id).root, row.stored_path), { force: true });
    return { project: getProject(id) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/generate', async (req) => {
    return { job: jobs.enqueue(req.params.id) };
  });

  app.post<{ Params: { id: string }; Body: { step?: string } }>('/api/projects/:id/retry', async (req) => {
    const step = z.enum(PIPELINE_STEPS.map((s) => s.id) as [StepId, ...StepId[]]).parse(req.body?.step);
    return { job: jobs.enqueue(req.params.id, step) };
  });

  app.post<{ Params: { id: string } }>('/api/projects/:id/cancel', async (req) => {
    jobs.cancel(req.params.id);
    return { ok: true };
  });

  /** Server-Sent Events: สถานะ pipeline แบบ real-time */
  app.get<{ Params: { id: string } }>('/api/projects/:id/events', (req, reply) => {
    const { id } = req.params;
    requireProject(id);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (job: JobState | null) => res.write(`event: job\ndata: ${JSON.stringify(job)}\n\n`);
    send(jobs.get(id));
    const onUpdate = (job: JobState) => {
      if (job.projectId === id) send(job);
    };
    jobs.on('update', onUpdate);
    const ping = setInterval(() => res.write(': ping\n\n'), 15000);
    req.raw.on('close', () => {
      clearInterval(ping);
      jobs.off('update', onUpdate);
    });
  });

  /** ไฟล์พรีวิว (รองรับ Range สำหรับ seek) */
  app.get<{ Params: { id: string; mediaId: string } }>('/api/projects/:id/proxy/:mediaId', async (req, reply) => {
    const { id, mediaId } = req.params;
    const file = projectPaths(id).proxy(mediaId);
    if (!existsSync(file)) return reply.status(404).send({ error: { code: 'NOT_READY', message: 'ไฟล์พรีวิวยังไม่พร้อม' } });
    return reply.sendFile(path.relative(projectsDir, file).split(path.sep).join('/'), projectsDir);
  });

  /** ภาพย่อของช็อต ณ เวลา t (สร้างครั้งแรกแล้วเก็บแคช) */
  app.get<{ Params: { id: string; mediaId: string }; Querystring: { t?: string } }>(
    '/api/projects/:id/thumb/:mediaId',
    async (req, reply) => {
      const { id, mediaId } = req.params;
      const t = Math.max(0, Number(req.query.t ?? 0)) || 0;
      const paths = projectPaths(id);
      const proxy = paths.proxy(mediaId);
      if (!existsSync(proxy)) return reply.status(404).send();
      const out = path.join(paths.thumbsDir, `${mediaId}_${Math.round(t * 10)}.jpg`);
      if (!existsSync(out) || statSync(out).size === 0) await makeThumb(proxy, t, out);
      reply.header('Cache-Control', 'public, max-age=86400');
      return reply.sendFile(path.relative(projectsDir, out).split(path.sep).join('/'), projectsDir);
    },
  );

}
