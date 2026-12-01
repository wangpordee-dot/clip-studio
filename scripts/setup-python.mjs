#!/usr/bin/env node
/**
 * สร้าง Python venv ที่ python/.venv แล้วติดตั้ง faster-whisper
 * แนะนำ Python 3.11 หรือ 3.12 (mediapipe ใน Phase 4 ยังไม่รองรับ 3.13 ดีนัก)
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PY_DIR = path.join(ROOT, 'python');
const VENV = path.join(PY_DIR, '.venv');
const win = process.platform === 'win32';

const candidates = win
  ? [['py', ['-3.12']], ['py', ['-3.11']], ['python', []], ['py', ['-3']]]
  : [['python3.12', []], ['python3.11', []], ['python3', []], ['python', []]];

function version(bin, pre) {
  const r = spawnSync(bin, [...pre, '-c', 'import sys;print("%d.%d" % sys.version_info[:2])'], { encoding: 'utf8' });
  return r.status === 0 ? r.stdout.trim() : null;
}

let chosen = null;
for (const [bin, pre] of candidates) {
  const v = version(bin, pre);
  if (!v) continue;
  const [maj, min] = v.split('.').map(Number);
  if (maj === 3 && min >= 10) {
    chosen = { bin, pre, v };
    break;
  }
}
if (!chosen) {
  console.error('ไม่พบ Python 3.10 ขึ้นไป — ติดตั้ง Python 3.12 จาก https://www.python.org/downloads/ แล้วรันใหม่');
  process.exit(1);
}
if (chosen.v === '3.13' || Number(chosen.v.split('.')[1]) > 13) {
  console.warn(`⚠️  ใช้ Python ${chosen.v} ได้สำหรับ Phase 1–3 แต่ Phase 4 (face tracking) แนะนำ 3.12`);
}
console.log(`ใช้ Python ${chosen.v} (${chosen.bin} ${chosen.pre.join(' ')})`);

const run = (bin, args) => {
  const r = spawnSync(bin, args, { stdio: 'inherit' });
  if (r.status !== 0) {
    console.error(`คำสั่งล้มเหลว: ${bin} ${args.join(' ')}`);
    process.exit(1);
  }
};

if (!existsSync(VENV)) run(chosen.bin, [...chosen.pre, '-m', 'venv', VENV]);
const py = win ? path.join(VENV, 'Scripts', 'python.exe') : path.join(VENV, 'bin', 'python');
run(py, ['-m', 'pip', 'install', '--upgrade', 'pip']);
run(py, ['-m', 'pip', 'install', '-r', path.join(PY_DIR, 'requirements.txt')]);
console.log('\n✅ ติดตั้ง Python เสร็จแล้ว — โมเดล Whisper จะดาวน์โหลดอัตโนมัติตอนถอดเสียงครั้งแรก (large-v3 ~3GB)');
