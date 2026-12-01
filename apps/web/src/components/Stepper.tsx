import { MAKE_STEPS, makeUrl, type MakeStep } from '../lib/router.ts';

const LABELS: Record<MakeStep, string> = {
  upload: 'อัปโหลดคลิป + ภาพ',
  generate: 'เจนให้',
  review: 'ตรวจทีละช็อต',
  render: 'เรนเดอร์',
};

export function Stepper({ projectId, current }: { projectId?: string; current: MakeStep }) {
  const idx = MAKE_STEPS.indexOf(current);
  return (
    <ol className="flex items-center gap-2 border-b border-zinc-200 bg-white px-6 py-3 text-sm">
      {MAKE_STEPS.map((s, i) => {
        const active = i === idx;
        const done = i < idx;
        const content = (
          <span
            className={`flex items-center gap-2 rounded-full px-3 py-1 ${
              active ? 'bg-ink text-white' : done ? 'text-ink' : 'text-zinc-400'
            }`}
          >
            <span
              className={`grid size-5 place-items-center rounded-full text-xs ${
                active ? 'bg-accent text-white' : done ? 'bg-accent-soft' : 'bg-zinc-100'
              }`}
            >
              {done ? '✓' : i + 1}
            </span>
            {LABELS[s]}
          </span>
        );
        return (
          <li key={s} className="flex items-center gap-2">
            {projectId && done ? <a href={makeUrl(projectId, s)}>{content}</a> : content}
            {i < MAKE_STEPS.length - 1 && <span className="text-zinc-300">→</span>}
          </li>
        );
      })}
    </ol>
  );
}
