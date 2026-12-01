#!/usr/bin/env node
/**
 * สร้างคลิปทดสอบ pipeline (ไม่ต้องมีคลิปจริง)
 * - ใช้ TTS ของเครื่อง: macOS `say`, Windows SAPI (PowerShell), Linux `espeak-ng`
 * - ใส่ช่วงเงียบหลายขนาด + เทคซ้ำ (พูดประโยคเดิม 2 รอบ) ไว้ทดสอบ Phase 2
 * - ได้ 2 ไฟล์: แนวตั้ง 1080×1920 (สถานที่ A) และแนวนอน 1920×1080 (สถานที่ B)
 * ถ้าไม่มี TTS จะใช้เสียง tone แทน (ถอดเสียงไม่ได้ แต่ทดสอบตัดช่วงเงียบได้)
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'data', 'test-clips');
const TMP = path.join(os.tmpdir(), `clip-studio-tts-${process.pid}`);
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
mkdirSync(OUT, { recursive: true });
mkdirSync(TMP, { recursive: true });

const has = (bin, args = ['--version']) => spawnSync(bin, args, { stdio: 'ignore' }).status === 0;

/** [ข้อความ, ภาษา, เงียบหลังพูด (วิ)] */
const CLIP_A = [
  ['Hi everyone, welcome back to my channel.', 'en', 0.9],
  ['Today I want to talk about my first month running a small cafe.', 'en', 1.6],
  ['สวัสดีค่ะ วันนี้จะมาเล่าเรื่องร้านกาแฟ', 'th', 0.7],
  ['The first week was honestly a disaster.', 'en', 0.5],
  ['The first week was honestly a total disaster.', 'en', 2.2],
  ['But then something surprising happened.', 'en', 0.4],
];
const CLIP_B = [
  ['So here I am in the garden, and sales went up thirty percent.', 'en', 1.2],
  ['ยอดขายเพิ่มขึ้นสามสิบเปอร์เซ็นต์', 'th', 0.8],
  ['What did I learn? Keep it simple, and talk to your customers.', 'en', 1.0],
  ['See you next time, bye!', 'en', 1.5],
];

function tts(text, lang, out) {
  if (process.platform === 'darwin' && has('say', ['-v', '?'])) {
    const voice = lang === 'th' ? 'Kanya' : 'Samantha';
    const aiff = out.replace(/\.wav$/, '.aiff');
    execFileSync('say', ['-v', voice, '-o', aiff, text]);
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-i', aiff, '-ar', '48000', '-ac', '1', out]);
    return true;
  }
  if (process.platform === 'win32') {
    const ps = `Add-Type -AssemblyName System.Speech; $s = New-Object System.Speech.Synthesis.SpeechSynthesizer; $s.SetOutputToWaveFile('${out}'); $s.Speak('${text.replace(/'/g, "''")}'); $s.Dispose()`;
    return spawnSync('powershell', ['-NoProfile', '-Command', ps], { stdio: 'ignore' }).status === 0;
  }
  if (has('espeak-ng')) {
    execFileSync('espeak-ng', ['-v', lang, '-s', '150', '-w', out, text]);
    return true;
  }
  return false;
}

function buildAudio(lines, name) {
  const parts = [];
  let usedTts = true;
  for (const [i, [text, lang, gap]] of lines.entries()) {
    const speech = path.join(TMP, `${name}-${i}.wav`);
    if (!tts(text, lang, speech)) {
      usedTts = false;
      execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=f=${300 + i * 60}:d=${1 + text.length / 30}`, '-ar', '48000', '-ac', '1', speech]);
    }
    const sil = path.join(TMP, `${name}-${i}-sil.wav`);
    // เสียงรบกวนเบา ๆ แทนความเงียบสนิท (เหมือนถ่ายจริง)
    execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `anoisesrc=d=${gap}:c=pink:a=0.002`, '-ar', '48000', '-ac', '1', sil]);
    parts.push(speech, sil);
  }
  const list = path.join(TMP, `${name}.txt`);
  writeFileSync(list, parts.map((p) => `file '${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n'));
  const wav = path.join(TMP, `${name}.wav`);
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-ar', '48000', '-ac', '1', wav]);
  return { wav, usedTts };
}

function buildVideo(audioWav, size, out, gain) {
  execFileSync(FFMPEG, [
    '-y', '-loglevel', 'error',
    '-f', 'lavfi', '-i', `testsrc2=s=${size}:r=30`,
    '-i', audioWav,
    '-af', `volume=${gain}`,
    '-shortest', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '28', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-b:a', '128k', out,
  ]);
}

const a = buildAudio(CLIP_A, 'a');
const b = buildAudio(CLIP_B, 'b');
// ไฟล์ B เสียงเบากว่า (จำลองถ่ายคนละที่) เพื่อทดสอบการปรับเสียงให้เท่ากัน
buildVideo(a.wav, '1080x1920', path.join(OUT, 'test-A-bedroom-vertical.mp4'), 1.0);
buildVideo(b.wav, '1920x1080', path.join(OUT, 'test-B-garden-horizontal.mp4'), 0.35);
rmSync(TMP, { recursive: true, force: true });

console.log(`สร้างคลิปทดสอบแล้วที่ ${OUT}`);
if (!a.usedTts || !b.usedTts) console.log('⚠️  ไม่พบ TTS ในเครื่อง ใช้เสียง tone แทน — ถอดเสียงจะไม่ได้คำ');
