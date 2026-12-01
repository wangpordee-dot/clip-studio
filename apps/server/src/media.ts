import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { AppError, ProbeSchema, parseSilenceDetect, type Probe, type TimeRange } from '@clip-studio/shared';
import { config } from './config.ts';
import { ffmpeg, run, tail } from './proc.ts';

const ensureDir = (file: string) => mkdirSync(path.dirname(file), { recursive: true });

function parseRate(r?: string): number {
  if (!r) return 0;
  const [a, b] = r.split('/').map(Number);
  return b ? a! / b : Number(a) || 0;
}

interface FfprobeStream {
  codec_type: string;
  codec_name?: string;
  width?: number;
  height?: number;
  avg_frame_rate?: string;
  r_frame_rate?: string;
  tags?: Record<string, string>;
  side_data_list?: { rotation?: number }[];
}

export async function probe(file: string): Promise<Probe> {
  const res = await run(
    config.bins.ffprobe,
    ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file],
    { notFoundCode: 'FFMPEG_NOT_FOUND' },
  );
  if (res.code !== 0) throw new AppError('PROBE_FAILED', tail(res.stderr));
  const data = JSON.parse(res.stdout) as { streams: FfprobeStream[]; format: { duration?: string } };
  const v = data.streams.find((s) => s.codec_type === 'video');
  if (!v || !v.width || !v.height) throw new AppError('NO_VIDEO_STREAM');
  const rotation = Number(v.side_data_list?.find((d) => d.rotation !== undefined)?.rotation ?? v.tags?.rotate ?? 0);
  const rotated = Math.abs(rotation) % 180 === 90;
  const fps = parseRate(v.avg_frame_rate) || parseRate(v.r_frame_rate) || 30;
  return ProbeSchema.parse({
    durationSec: Number(data.format.duration ?? 0),
    width: rotated ? v.height : v.width,
    height: rotated ? v.width : v.height,
    fps: Math.round(fps * 1000) / 1000,
    hasAudio: data.streams.some((s) => s.codec_type === 'audio'),
    videoCodec: v.codec_name,
    rotation,
  });
}

/** สายกรองเสียงพูด: ตัดเสียงทุ้มรบกวน + compressor ให้ดังสม่ำเสมอ */
const VOICE_CHAIN = 'highpass=f=80,acompressor=threshold=0.1:ratio=3:attack=5:release=120:makeup=1';
const LOUDNORM_TARGET = 'I=-16:TP=-1.5:LRA=11';

/**
 * ปรับเสียงพูดให้ดังเท่ากันทุกไฟล์ (loudnorm 2 รอบ) → WAV mono 48kHz
 * ไฟล์ต้นฉบับไม่ถูกแก้ ผลลัพธ์เป็นไฟล์ใหม่
 */
export async function normalizeAudio(src: string, out: string, durationSec: number, onProgress: (p: number) => void) {
  ensureDir(out);
  const pass1 = await ffmpeg(
    ['-i', src, '-vn', '-af', `${VOICE_CHAIN},loudnorm=${LOUDNORM_TARGET}:print_format=json`, '-f', 'null', '-'],
    durationSec,
    (p) => onProgress(p * 0.5),
  );
  if (pass1.code !== 0) throw new AppError('AUDIO_FAILED', tail(pass1.stderr));
  const json = /\{[^{}]*"input_i"[^{}]*\}/s.exec(pass1.stderr)?.[0];
  let loudnorm = `loudnorm=${LOUDNORM_TARGET}`;
  if (json) {
    const m = JSON.parse(json) as Record<string, string>;
    const finite = ['input_i', 'input_tp', 'input_lra', 'input_thresh', 'target_offset'].every((k) =>
      Number.isFinite(Number(m[k])),
    );
    if (finite) {
      loudnorm += `:measured_I=${m.input_i}:measured_TP=${m.input_tp}:measured_LRA=${m.input_lra}:measured_thresh=${m.input_thresh}:offset=${m.target_offset}:linear=true`;
    }
  }
  const pass2 = await ffmpeg(
    ['-y', '-i', src, '-vn', '-af', `${VOICE_CHAIN},${loudnorm}`, '-ar', '48000', '-ac', '1', '-c:a', 'pcm_s16le', out],
    durationSec,
    (p) => onProgress(0.5 + p * 0.5),
  );
  if (pass2.code !== 0) throw new AppError('AUDIO_FAILED', tail(pass2.stderr));
}

/**
 * ไฟล์พรีวิว: ด้านสั้น 720px, keyframe ถี่ (seek เร็ว), ใช้เสียงที่ปรับระดับแล้ว
 */
export async function makeProxy(
  src: string,
  audio: string | null,
  out: string,
  durationSec: number,
  onProgress: (p: number) => void,
) {
  ensureDir(out);
  const args = ['-y', '-i', src];
  if (audio) args.push('-i', audio);
  args.push(
    '-map', '0:v:0',
    ...(audio ? ['-map', '1:a:0'] : []),
    '-vf', "scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)',format=yuv420p",
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-g', '15',
    ...(audio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
    '-movflags', '+faststart',
    out,
  );
  const res = await ffmpeg(args, durationSec, onProgress);
  if (res.code !== 0) throw new AppError('PROXY_FAILED', tail(res.stderr));
}

export async function detectSilence(
  audio: string,
  durationSec: number,
  opts: { thresholdDb: number; minSilenceSec: number },
  onProgress: (p: number) => void,
): Promise<TimeRange[]> {
  const res = await ffmpeg(
    ['-i', audio, '-af', `silencedetect=noise=${opts.thresholdDb}dB:d=${opts.minSilenceSec}`, '-f', 'null', '-'],
    durationSec,
    onProgress,
  );
  if (res.code !== 0) throw new AppError('SILENCE_FAILED', tail(res.stderr));
  return parseSilenceDetect(res.stderr, durationSec);
}

export async function makeThumb(video: string, atSec: number, out: string) {
  ensureDir(out);
  const res = await run(
    config.bins.ffmpeg,
    ['-hide_banner', '-nostdin', '-y', '-ss', atSec.toFixed(3), '-i', video, '-frames:v', '1', '-vf', 'scale=-2:320', '-q:v', '5', out],
    { notFoundCode: 'FFMPEG_NOT_FOUND' },
  );
  if (res.code !== 0) throw new AppError('PROXY_FAILED', tail(res.stderr));
}
