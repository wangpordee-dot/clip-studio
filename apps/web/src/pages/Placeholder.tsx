export function Placeholder({ title, phase }: { title: string; phase: number }) {
  return (
    <div className="grid h-full place-items-center p-10 text-center">
      <div>
        <h1 className="text-xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm text-zinc-500">จะทำใน Phase {phase}</p>
      </div>
    </div>
  );
}
