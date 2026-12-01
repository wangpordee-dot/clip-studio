import { mkdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { AppError, WordSchema, type Word } from '@clip-studio/shared';
import { z } from 'zod';
import { config, modelsDir } from './config.ts';
import { pythonBin, run, tail } from './proc.ts';

const TranscriptSchema = z.object({
  language: z.string().nullable().optional(),
  duration: z.number(),
  model: z.string().optional(),
  words: z.array(WordSchema),
  segments: z.array(z.object({ start: z.number(), end: z.number(), text: z.string() })),
});
export type Transcript = z.infer<typeof TranscriptSchema>;

export async function transcribe(audio: string, out: string, onProgress: (p: number) => void): Promise<Transcript> {
  mkdirSync(path.dirname(out), { recursive: true });
  mkdirSync(modelsDir, { recursive: true });
  const script = path.join(config.pythonDir, 'transcribe.py');
  const res = await run(
    pythonBin(),
    [script, '--audio', audio, '--out', out, '--model', config.whisper.model, '--device', config.whisper.device, '--models-dir', modelsDir, '--ffmpeg', config.bins.ffmpeg, ...(config.whisper.language ? ['--language', config.whisper.language] : [])],
    {
      notFoundCode: 'PYTHON_NOT_FOUND',
      onStderrLine: (line) => {
        const m = /^PROGRESS ([\d.]+)/.exec(line);
        if (m) onProgress(Number(m[1]));
      },
    },
  );
  if (res.code === 2) throw new AppError('WHISPER_NOT_INSTALLED', tail(res.stderr, 4));
  if (res.code === 3) throw new AppError('WHISPER_MODEL_DOWNLOAD', tail(res.stderr, 6));
  if (res.code !== 0) throw new AppError('TRANSCRIBE_FAILED', tail(res.stderr));
  return readTranscript(out);
}

export function readTranscript(file: string): Transcript {
  return TranscriptSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

export function cleanWords(words: Word[]): Word[] {
  return words.filter((w) => w.end > w.start && w.text.trim().length > 0);
}
