#!/usr/bin/env node
/** ตรวจว่าเครื่องพร้อมใช้งานไหม: npm run check */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
if (existsSync(path.join(ROOT, '.env'))) process.loadEnvFile(path.join(ROOT, '.env'));
const win = process.platform === 'win32';
const venvPy = path.join(ROOT, 'python', '.venv', win ? 'Scripts/python.exe' : 'bin/python');
const py = process.env.PYTHON_PATH || (existsSync(venvPy) ? venvPy : win ? 'python' : 'python3');

const check = (label, bin, args, hint) => {
  const r = spawnSync(bin, args, { encoding: 'utf8' });
  const ok = r.status === 0;
  const out = (r.stdout || r.stderr || '').split(/\r?\n/)[0];
  console.log(`${ok ? '✅' : '❌'} ${label.padEnd(16)} ${ok ? out : hint}`);
  return ok;
};

const major = Number(process.versions.node.split('.')[0]);
console.log(`${major >= 22 ? '✅' : '❌'} ${'Node.js'.padEnd(16)} ${process.version}${major >= 22 ? '' : ' — ต้องใช้ 22 ขึ้นไป'}`);
let ok = major >= 22;
ok = check('FFmpeg', process.env.FFMPEG_PATH || 'ffmpeg', ['-version'], 'ไม่พบ — ติดตั้ง FFmpeg (ดู README)') && ok;
ok = check('ffprobe', process.env.FFPROBE_PATH || 'ffprobe', ['-version'], 'ไม่พบ (มากับ FFmpeg)') && ok;
ok = check('Python', py, ['--version'], 'ไม่พบ — รัน npm run setup:py') && ok;
ok =
  check('faster-whisper', py, ['-c', 'import faster_whisper;print(faster_whisper.__version__)'], 'ยังไม่ติดตั้ง — รัน npm run setup:py') && ok;
console.log(`${process.env.ANTHROPIC_API_KEY ? '✅' : '⏳'} ${'Claude API key'.padEnd(16)} ${process.env.ANTHROPIC_API_KEY ? 'ตั้งค่าแล้ว' : 'ยังไม่ได้ใส่ใน .env (ต้องใช้ตั้งแต่ Phase 2)'}`);
console.log(`ℹ️  ${'Whisper model'.padEnd(16)} ${process.env.WHISPER_MODEL || 'large-v3'}`);
process.exit(ok ? 0 : 1);
