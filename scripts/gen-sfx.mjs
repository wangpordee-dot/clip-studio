#!/usr/bin/env node
/**
 * สร้าง SFX placeholder ด้วย FFmpeg (ไม่ดาวน์โหลดจากเว็บ)
 * เอาไฟล์เสียงที่มีไลเซนส์มาแทนได้: วางไฟล์ชื่อเดียวกันทับใน assets/sfx/
 */
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIR = path.join(ROOT, 'assets', 'sfx');
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

const SFX = [
  { id: 'ding', name: 'Ding', category: 'accent', tags: ['เน้น', 'ตัวเลข', 'สำเร็จ'],
    filter: 'sine=f=1318:d=0.6,volume=0.6,afade=t=out:st=0.05:d=0.55' },
  { id: 'pop', name: 'Pop', category: 'text', tags: ['ข้อความเด้ง', 'word pop'],
    filter: "aevalsrc='sin(2*PI*(600-500*t/0.08)*t)*exp(-t*40)':d=0.12" },
  { id: 'whoosh', name: 'Whoosh', category: 'transition', tags: ['เปลี่ยนฉาก', 'transition'],
    filter: 'anoisesrc=d=0.45:c=pink:a=0.6,bandpass=f=1200:w=900,afade=t=in:d=0.2,afade=t=out:st=0.2:d=0.25' },
  { id: 'punch', name: 'Punch', category: 'impact', tags: ['punch-in', 'มุก', 'พีค'],
    filter: "aevalsrc='(sin(2*PI*70*t)+0.3*random(0))*exp(-t*18)':d=0.3,lowpass=f=900" },
  { id: 'click', name: 'Click', category: 'ui', tags: ['คลิก', 'เบา'],
    filter: "aevalsrc='random(0)*exp(-t*300)':d=0.04,highpass=f=2000" },
];

for (const s of SFX) {
  execFileSync(FFMPEG, ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', s.filter, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', path.join(DIR, `${s.id}.wav`)]);
}
const index = SFX.map(({ filter: _f, ...s }) => ({ ...s, file: `${s.id}.wav`, license: 'placeholder (สร้างด้วย FFmpeg)' }));
writeFileSync(path.join(DIR, 'sfx.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`สร้าง SFX placeholder ${SFX.length} เสียงที่ ${DIR}`);
