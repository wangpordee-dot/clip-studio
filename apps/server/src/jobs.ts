/**
 * คิวงานในโปรเซส (ทำทีละงาน เพราะ Whisper/FFmpeg ใช้ CPU หนัก) + ส่งสถานะผ่าน event ให้ SSE
 */
import { EventEmitter } from 'node:events';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import {
  AppError,
  PIPELINE_STEPS,
  initialSteps,
  toAppError,
  type JobState,
  type StepId,
} from '@clip-studio/shared';
import { projectPaths } from './config.ts';
import { getJob, getProjectRow, listMedia, saveJob, updateProject } from './db.ts';
import { STEPS, loadEditStyle } from './pipeline.ts';

class JobManager extends EventEmitter {
  private queue: string[] = [];
  private running: string | null = null;
  private jobs = new Map<string, JobState>();
  private aborts = new Map<string, AbortController>();
  private lastEmit = new Map<string, number>();

  get(projectId: string): JobState | null {
    return this.jobs.get(projectId) ?? getJob(projectId);
  }

  isBusy(projectId: string) {
    return this.running === projectId || this.queue.includes(projectId);
  }

  /** เริ่ม pipeline ตั้งแต่ขั้น fromStep (ไม่ระบุ = ทั้งหมด) */
  enqueue(projectId: string, fromStep?: StepId) {
    if (!getProjectRow(projectId)) throw new AppError('PROJECT_NOT_FOUND');
    if (this.isBusy(projectId)) throw new AppError('JOB_RUNNING');
    if (listMedia(projectId, 'source').length === 0) throw new AppError('NO_SOURCES');

    const fromIdx = fromStep ? PIPELINE_STEPS.findIndex((s) => s.id === fromStep) : 0;
    const prev = getJob(projectId);
    const steps = initialSteps().map((s, i) => {
      const old = prev?.steps.find((p) => p.id === s.id);
      return i < fromIdx && old?.status === 'done' ? old : s;
    });
    const job: JobState = { projectId, status: 'queued', steps, updatedAt: Date.now() };
    this.jobs.set(projectId, job);
    saveJob(projectId, job);
    updateProject(projectId, { status: 'generating' });
    this.queue.push(projectId);
    this.emitUpdate(job, true);
    void this.pump();
    return job;
  }

  cancel(projectId: string) {
    this.queue = this.queue.filter((id) => id !== projectId);
    this.aborts.get(projectId)?.abort();
  }

  private emitUpdate(job: JobState, force = false) {
    job.updatedAt = Date.now();
    const last = this.lastEmit.get(job.projectId) ?? 0;
    if (!force && job.updatedAt - last < 250) return; // จำกัด ~4 ครั้ง/วินาที
    this.lastEmit.set(job.projectId, job.updatedAt);
    this.emit('update', job);
  }

  private async pump() {
    if (this.running) return;
    const projectId = this.queue.shift();
    if (!projectId) return;
    this.running = projectId;
    try {
      await this.runJob(projectId);
    } finally {
      this.running = null;
      void this.pump();
    }
  }

  private async runJob(projectId: string) {
    const job = this.jobs.get(projectId)!;
    const row = getProjectRow(projectId)!;
    const paths = projectPaths(projectId);
    mkdirSync(path.join(paths.root, 'proxy'), { recursive: true });
    const abort = new AbortController();
    this.aborts.set(projectId, abort);
    job.status = 'running';

    const ctx = {
      projectId,
      paths,
      sources: listMedia(projectId, 'source'),
      style: loadEditStyle(row.edit_style_id),
      signal: abort.signal,
      report: (_p: number, _d?: string) => {},
    };

    try {
      for (const step of job.steps) {
        if (step.status === 'done') continue;
        step.status = 'running';
        step.progress = 0;
        step.startedAt = Date.now();
        step.finishedAt = undefined;
        step.error = undefined;
        step.detail = undefined;
        this.emitUpdate(job, true);
        ctx.report = (p, d) => {
          step.progress = Math.max(0, Math.min(1, p));
          if (d !== undefined) step.detail = d;
          this.emitUpdate(job);
        };
        try {
          const summary = await STEPS[step.id](ctx);
          step.status = 'done';
          step.progress = 1;
          step.detail = summary || undefined;
          step.finishedAt = Date.now();
          saveJob(projectId, job);
          this.emitUpdate(job, true);
        } catch (err) {
          const e = toAppError(err);
          step.status = 'error';
          step.finishedAt = Date.now();
          step.error = { code: e.code, message: e.message, detail: e.detail };
          throw e;
        }
      }
      job.status = 'done';
      updateProject(projectId, { status: 'review' });
    } catch (err) {
      job.status = 'error';
      updateProject(projectId, { status: 'error' });
      console.error(`[job ${projectId}]`, toAppError(err).toJSON());
    } finally {
      this.aborts.delete(projectId);
      saveJob(projectId, job);
      this.emitUpdate(job, true);
      this.jobs.delete(projectId);
    }
  }
}

export const jobs = new JobManager();
jobs.setMaxListeners(100);
