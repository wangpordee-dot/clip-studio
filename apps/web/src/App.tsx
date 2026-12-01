import { HealthBanner } from './components/HealthBanner.tsx';
import { Stepper } from './components/Stepper.tsx';
import { GeneratePage } from './pages/GeneratePage.tsx';
import { Placeholder } from './pages/Placeholder.tsx';
import { ReviewPage } from './pages/ReviewPage.tsx';
import { UploadPage } from './pages/UploadPage.tsx';
import { useRoute } from './lib/router.ts';

const NAV = [
  { id: 'make', label: 'ทำคลิป', href: '#/make', icon: '🎬' },
  { id: 'motion-lab', label: 'Motion Lab', href: '#/motion-lab', icon: '✨' },
  { id: 'brand-kit', label: 'Brand Kit', href: '#/brand-kit', icon: '🎨' },
] as const;

export function App() {
  const route = useRoute();

  return (
    <div className="flex h-full">
      <aside className="flex w-52 shrink-0 flex-col border-r border-zinc-200 bg-white px-3 py-5">
        <a href="#/make" className="mb-6 px-2 text-lg font-bold tracking-tight">
          Clip <span className="text-accent">Studio</span>
        </a>
        <nav className="flex flex-col gap-1">
          {NAV.map((n) => (
            <a
              key={n.id}
              href={n.href}
              className={`flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition ${
                route.page === n.id ? 'bg-accent-soft text-ink' : 'text-zinc-600 hover:bg-zinc-100'
              }`}
            >
              <span aria-hidden>{n.icon}</span>
              {n.label}
            </a>
          ))}
        </nav>
        <p className="mt-auto px-2 text-xs text-zinc-400">Phase 1 · ยังไม่มี AI</p>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <HealthBanner />
        {route.page === 'make' && (
          <>
            <Stepper projectId={route.projectId} current={route.step} />
            <div className="min-h-0 flex-1 overflow-auto">
              {route.step === 'upload' && <UploadPage key={route.projectId ?? 'new'} projectId={route.projectId} />}
              {route.step === 'generate' && route.projectId && <GeneratePage projectId={route.projectId} />}
              {route.step === 'review' && route.projectId && <ReviewPage projectId={route.projectId} />}
              {route.step === 'render' && <Placeholder title="④ เรนเดอร์" phase={5} />}
            </div>
          </>
        )}
        {route.page === 'motion-lab' && <Placeholder title="Motion Lab" phase={6} />}
        {route.page === 'brand-kit' && <Placeholder title="Brand Kit" phase={5} />}
      </main>
    </div>
  );
}
