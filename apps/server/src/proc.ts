/**
 * รันโปรแกรมภายนอก (ffmpeg, ffprobe, python) แบบข้ามแพลตฟอร์ม
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { AppError, type ErrorCode } from '@clip-studio/shared';
import { config } from './config.ts';

export interface RunOptions {
  /** เรียกทุกบรรทัดของ stdout */
  onStdoutLine?: (line: string) => void;
  onStderrLine?: (line: string) => void;
  signal?: AbortSignal;
  /** รหัส error ถ้าหาโปรแกรมไม่เจอ */
  notFoundCode?: ErrorCode;
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export function run(bin: string, args: string[], opts: RunOptions = {}): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { windowsHide: true, signal: opts.signal });
    let stdout = '';
    let stderr = '';
    let outBuf = '';
    let errBuf = '';
    const lines = (buf: string, chunk: string, cb?: (l: string) => void) => {
      buf += chunk;
      const parts = buf.split(/\r?\n|\r/);
      const rest = parts.pop() ?? '';
      if (cb) for (const p of parts) cb(p);
      return rest;
    };
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (d: string) => {
      stdout += d;
      outBuf = lines(outBuf, d, opts.onStdoutLine);
    });
    child.stderr.on('data', (d: string) => {
      stderr += d;
      // กัน stderr บวมเกิน (ffmpeg log ยาว) — เก็บแค่ 4MB ท้าย
      if (stderr.length > 4_000_000) stderr = stderr.slice(-2_000_000);
      errBuf = lines(errBuf, d, opts.onStderrLine);
    });
    child.on('error', (err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') reject(new AppError(opts.notFoundCode ?? 'UNKNOWN', `${bin}: ${err.message}`));
      else if (err.name === 'AbortError') reject(new AppError('CANCELLED'));
      else reject(err);
    });
    child.on('close', (code) => {
      if (outBuf && opts.onStdoutLine) opts.onStdoutLine(outBuf);
      if (errBuf && opts.onStderrLine) opts.onStderrLine(errBuf);
      resolve({ code: code ?? -1, stdout, stderr });
    });
  });
}

/** ffmpeg พร้อมรายงานความคืบหน้า (0–1) จาก -progress pipe:1 */
export async function ffmpeg(args: string[], durationSec: number, onProgress?: (p: number) => void, signal?: AbortSignal) {
  const res = await run(config.bins.ffmpeg, ['-hide_banner', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args], {
    signal,
    notFoundCode: 'FFMPEG_NOT_FOUND',
    onStdoutLine: (line) => {
      const m = /^out_time_(?:us|ms)=(\d+)/.exec(line);
      if (m && durationSec > 0 && onProgress) onProgress(Math.min(1, Number(m[1]) / 1e6 / durationSec));
    },
  });
  return res;
}

export function tail(text: string, lines = 12) {
  return text.trim().split(/\r?\n/).slice(-lines).join('\n');
}

/** หา Python: PYTHON_PATH → venv ของโปรเจกต์ → python3/python ในระบบ */
export function pythonBin(): string {
  if (config.bins.python) return config.bins.python;
  const venv =
    process.platform === 'win32'
      ? path.join(config.pythonDir, '.venv', 'Scripts', 'python.exe')
      : path.join(config.pythonDir, '.venv', 'bin', 'python');
  if (existsSync(venv)) return venv;
  return process.platform === 'win32' ? 'python' : 'python3';
}
