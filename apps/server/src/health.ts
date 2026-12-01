/** ตรวจว่าเครื่องมีโปรแกรมที่ต้องใช้ครบไหม (แสดงเป็นแถบเตือนในหน้าเว็บ) */
import { config } from './config.ts';
import { pythonBin, run } from './proc.ts';

export interface DepStatus {
  ok: boolean;
  version?: string;
  message?: string;
}

let cache: { at: number; value: Record<string, DepStatus> } | null = null;

async function version(bin: string, args: string[]) {
  try {
    const r = await run(bin, args);
    return r.code === 0 ? (r.stdout || r.stderr).split(/\r?\n/)[0]?.trim() : null;
  } catch {
    return null;
  }
}

export async function checkDeps(force = false) {
  if (!force && cache && Date.now() - cache.at < 30_000) return cache.value;
  const [ffmpeg, ffprobe, python] = await Promise.all([
    version(config.bins.ffmpeg, ['-version']),
    version(config.bins.ffprobe, ['-version']),
    version(pythonBin(), ['--version']),
  ]);
  let whisper: string | null = null;
  if (python) {
    whisper = await version(pythonBin(), [
      '-c',
      'import faster_whisper, sys; sys.stdout.write("faster-whisper " + faster_whisper.__version__)',
    ]);
  }
  const value: Record<string, DepStatus> = {
    ffmpeg: ffmpeg ? { ok: true, version: ffmpeg } : { ok: false, message: 'ไม่พบ FFmpeg — ติดตั้งแล้วเปิดแอปใหม่' },
    ffprobe: ffprobe ? { ok: true, version: ffprobe } : { ok: false, message: 'ไม่พบ ffprobe (มากับ FFmpeg)' },
    python: python ? { ok: true, version: python } : { ok: false, message: 'ไม่พบ Python — รัน npm run setup:py' },
    whisper: whisper
      ? { ok: true, version: `${whisper} · โมเดล ${config.whisper.model}` }
      : { ok: false, message: 'ยังไม่ได้ติดตั้ง faster-whisper — รัน npm run setup:py' },
    claude: config.claude.apiKey
      ? { ok: true, version: config.claude.model }
      : { ok: false, message: 'ยังไม่ได้ใส่ ANTHROPIC_API_KEY ใน .env (ต้องใช้ตั้งแต่ Phase 2)' },
  };
  cache = { at: Date.now(), value };
  return value;
}
