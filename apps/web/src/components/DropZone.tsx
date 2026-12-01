import { useRef, useState, type ReactNode } from 'react';

export function DropZone({
  accept,
  extensions,
  onFiles,
  onReject,
  title,
  hint,
  children,
}: {
  accept: string;
  extensions: string[];
  onFiles: (files: File[]) => void;
  onReject: (names: string[]) => void;
  title: string;
  hint: string;
  children?: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  const take = (list: FileList | null) => {
    if (!list) return;
    const files = Array.from(list);
    const ok = files.filter((f) => extensions.some((e) => f.name.toLowerCase().endsWith(e)));
    const bad = files.filter((f) => !ok.includes(f)).map((f) => f.name);
    if (bad.length) onReject(bad);
    if (ok.length) onFiles(ok);
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        take(e.dataTransfer.files);
      }}
      className={`rounded-2xl border-2 border-dashed p-5 transition ${
        over ? 'border-accent bg-accent-soft' : 'border-zinc-300 bg-white'
      }`}
    >
      <button type="button" onClick={() => input.current?.click()} className="w-full text-left">
        <div className="font-semibold">{title}</div>
        <div className="text-sm text-zinc-500">{hint}</div>
      </button>
      <input
        ref={input}
        type="file"
        multiple
        accept={accept}
        className="hidden"
        onChange={(e) => {
          take(e.target.files);
          e.target.value = '';
        }}
      />
      {children}
    </div>
  );
}
