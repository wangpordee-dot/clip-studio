import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

const envFile = path.join(ROOT_DIR, '.env');
if (existsSync(envFile)) process.loadEnvFile(envFile);

const env = process.env;

export const config = {
  port: Number(env.PORT ?? 8771),
  isProd: env.NODE_ENV === 'production',
  dataDir: path.resolve(ROOT_DIR, env.DATA_DIR ?? 'data'),
  presetsDir: path.join(ROOT_DIR, 'presets'),
  pythonDir: path.join(ROOT_DIR, 'python'),
  webDir: path.join(ROOT_DIR, 'apps', 'web'),
  whisper: {
    model: env.WHISPER_MODEL ?? 'large-v3',
    device: env.WHISPER_DEVICE ?? 'auto',
    /** th / en / ว่าง = ตรวจจับอัตโนมัติ (ตรวจครั้งเดียวต่อไฟล์) */
    language: env.WHISPER_LANGUAGE ?? '',
  },
  bins: {
    ffmpeg: env.FFMPEG_PATH || 'ffmpeg',
    ffprobe: env.FFPROBE_PATH || 'ffprobe',
    python: env.PYTHON_PATH || '',
  },
  claude: {
    apiKey: env.ANTHROPIC_API_KEY ?? '',
    model: env.CLAUDE_MODEL ?? 'claude-sonnet-5-5',
  },
};

export const projectsDir = path.join(config.dataDir, 'projects');
export const modelsDir = path.join(config.dataDir, 'models');

/** path ของไฟล์ต่าง ๆ ในโปรเจกต์ (ตั้งชื่อตาม sourceId) */
export function projectPaths(projectId: string) {
  const root = path.join(projectsDir, projectId);
  return {
    root,
    sourcesDir: path.join(root, 'sources'),
    assetsDir: path.join(root, 'assets'),
    proxy: (id: string) => path.join(root, 'proxy', `${id}.mp4`),
    audio: (id: string) => path.join(root, 'audio', `${id}.wav`),
    silence: (id: string) => path.join(root, 'silence', `${id}.json`),
    transcript: (id: string) => path.join(root, 'transcript', `${id}.json`),
    thumbsDir: path.join(root, 'thumbs'),
  };
}
