/**
 * Pipeline ขั้น ② (Phase 1: ยังไม่มี AI)
 * probe → ปรับเสียง → proxy → ตัดช่วงเงียบ → ถอดเสียง → แบ่งช็อต
 * ทุกขั้นเขียนผลเป็นไฟล์ใน data/projects/<id>/ จึงลองใหม่เฉพาะขั้นได้
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { nanoid } from 'nanoid';
import {
  AppError,
  EDL_SCHEMA_VERSION,
  EditStyleSchema,
  EdlSchema,
  buildShotsFromSpeech,
  formatTime,
  speechRanges,
  type EditStyle,
  type Probe,
  type StepId,
  type TimeRange,
} from '@clip-studio/shared';
import { config, projectPaths } from './config.ts';
import { getProjectRow, listMedia, saveEdl, setMediaProbe, type MediaRow } from './db.ts';
import { detectSilence, makeProxy, normalizeAudio, probe } from './media.ts';
import { cleanWords, readTranscript, transcribe } from './transcribe.ts';

export interface StepContext {
  projectId: string;
  paths: ReturnType<typeof projectPaths>;
  sources: MediaRow[];
  style: EditStyle;
  /** progress 0–1 ของทั้งขั้น + ข้อความสั้น */
  report: (progress: number, detail?: string) => void;
  signal: AbortSignal;
}

export function loadEditStyle(id: string): EditStyle {
  const file = path.join(config.presetsDir, 'edit-styles', `${path.basename(id)}.json`);
  const fallback = path.join(config.presetsDir, 'edit-styles', 'vlog-energy.json');
  return EditStyleSchema.parse(JSON.parse(readFileSync(existsSync(file) ? file : fallback, 'utf8')));
}

const srcPath = (ctx: StepContext, m: MediaRow) => path.join(ctx.paths.root, m.stored_path);
const probeOf = (m: MediaRow): Probe => {
  if (!m.probe) throw new AppError('PROBE_FAILED', `ยังไม่ได้อ่านข้อมูลไฟล์ ${m.filename}`);
  return JSON.parse(m.probe) as Probe;
};

/** วนทำทีละไฟล์ แล้วรวม progress เป็นของทั้งขั้น */
async function eachSource(
  ctx: StepContext,
  fn: (m: MediaRow, report: (p: number) => void, i: number) => Promise<void>,
) {
  const n = ctx.sources.length;
  for (let i = 0; i < n; i++) {
    if (ctx.signal.aborted) throw new AppError('CANCELLED');
    const m = ctx.sources[i]!;
    const label = n > 1 ? `คลิป ${i + 1}/${n} · ${m.filename}` : m.filename;
    ctx.report(i / n, label);
    await fn(m, (p) => ctx.report((i + p) / n, label), i);
  }
  ctx.report(1);
}

interface SilenceFile {
  thresholdDb: number;
  minSilenceSec: number;
  paddingSec: number;
  durationSec: number;
  silences: TimeRange[];
  speech: TimeRange[];
}

export const STEPS: Record<StepId, (ctx: StepContext) => Promise<string | void>> = {
  async probe(ctx) {
    const all = listMedia(ctx.projectId);
    let total = 0;
    for (const [i, m] of all.entries()) {
      ctx.report(i / all.length, m.filename);
      if (m.kind === 'image') continue;
      const p = await probe(path.join(ctx.paths.root, m.stored_path)).catch((e: unknown) => {
        if (e instanceof AppError) throw new AppError(e.code, `${m.filename}: ${e.detail ?? ''}`);
        throw e;
      });
      if (m.role === 'source' && !p.hasAudio) throw new AppError('NO_AUDIO', m.filename);
      setMediaProbe(m.id, p);
      m.probe = JSON.stringify(p);
      if (m.role === 'source') total += p.durationSec;
    }
    // อัปเดต sources ใน ctx ให้มี probe ล่าสุด
    ctx.sources = listMedia(ctx.projectId, 'source');
    return `${ctx.sources.length} คลิป · รวม ${formatTime(total)}`;
  },

  async audio(ctx) {
    await eachSource(ctx, (m, report) =>
      normalizeAudio(srcPath(ctx, m), ctx.paths.audio(m.id), probeOf(m).durationSec, report),
    );
    return `${ctx.sources.length} คลิป · ปรับเป็น -16 LUFS เท่ากันทุกไฟล์`;
  },

  async proxy(ctx) {
    await eachSource(ctx, (m, report) => {
      const audio = ctx.paths.audio(m.id);
      return makeProxy(srcPath(ctx, m), existsSync(audio) ? audio : null, ctx.paths.proxy(m.id), probeOf(m).durationSec, report);
    });
    return `${ctx.sources.length} คลิป`;
  },

  async silence(ctx) {
    const { thresholdDb, minSilenceSec, paddingSec } = ctx.style.silence;
    let removed = 0;
    let total = 0;
    await eachSource(ctx, async (m, report) => {
      const durationSec = probeOf(m).durationSec;
      const silences = await detectSilence(ctx.paths.audio(m.id), durationSec, { thresholdDb, minSilenceSec }, report);
      const speech = speechRanges(silences, durationSec, { paddingSec });
      const kept = speech.reduce((s, r) => s + r.end - r.start, 0);
      removed += durationSec - kept;
      total += durationSec;
      const out: SilenceFile = { thresholdDb, minSilenceSec, paddingSec, durationSec, silences, speech };
      writeJson(ctx.paths.silence(m.id), out);
    });
    return `ตัดเงียบออก ${Math.round(removed)} วิ · เหลือ ${formatTime(total - removed)}`;
  },

  async transcribe(ctx) {
    let words = 0;
    let lang = '';
    await eachSource(ctx, async (m, report) => {
      const t = await transcribe(ctx.paths.audio(m.id), ctx.paths.transcript(m.id), report);
      words += t.words.length;
      lang = t.language ?? lang;
    });
    return `${words} คำ${lang ? ` · ภาษา ${lang}` : ''} · โมเดล ${config.whisper.model}`;
  },

  async shots(ctx) {
    const row = getProjectRow(ctx.projectId);
    const shots = ctx.sources.flatMap((m) => {
      const silence = JSON.parse(readFileSync(ctx.paths.silence(m.id), 'utf8')) as SilenceFile;
      const words = cleanWords(readTranscript(ctx.paths.transcript(m.id)).words);
      return buildShotsFromSpeech({
        sourceId: m.id,
        ranges: silence.speech,
        words,
        minSec: ctx.style.shots.minSec,
        maxSec: ctx.style.shots.maxSec,
        makeId: () => nanoid(8),
      });
    });
    const edl = EdlSchema.parse({
      schemaVersion: EDL_SCHEMA_VERSION,
      editStyleId: row?.edit_style_id ?? ctx.style.id,
      shots,
    });
    saveEdl(ctx.projectId, edl);
    const kept = edl.shots.filter((s) => s.keep).length;
    return `${kept} ช็อต${edl.shots.length > kept ? ` (ตัดทิ้ง ${edl.shots.length - kept})` : ''}`;
  },
};

function writeJson(file: string, data: unknown) {
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data), 'utf8');
}
