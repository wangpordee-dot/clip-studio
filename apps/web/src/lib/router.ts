import { useEffect, useState } from 'react';

/** routing แบบ hash: #/make/:projectId/:step */
export type Route =
  | { page: 'make'; projectId?: string; step: MakeStep }
  | { page: 'motion-lab' }
  | { page: 'brand-kit' };

export const MAKE_STEPS = ['upload', 'generate', 'review', 'render'] as const;
export type MakeStep = (typeof MAKE_STEPS)[number];

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'motion-lab') return { page: 'motion-lab' };
  if (parts[0] === 'brand-kit') return { page: 'brand-kit' };
  const projectId = parts[1];
  const step = (MAKE_STEPS as readonly string[]).includes(parts[2] ?? '') ? (parts[2] as MakeStep) : 'upload';
  return { page: 'make', projectId, step: projectId ? step : 'upload' };
}

export function navigate(path: string) {
  window.location.hash = path.startsWith('#') ? path : `#${path}`;
}

export const makeUrl = (projectId: string, step: MakeStep) => `#/make/${projectId}/${step}`;

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const on = () => setRoute(parseHash(window.location.hash));
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);
  return route;
}

/** เลือกขั้นที่ควรไปต่อตามสถานะโปรเจกต์ (ใช้กับรายการ "ทำต่อ") */
export function stepForStatus(status: string): MakeStep {
  switch (status) {
    case 'generating':
    case 'error':
      return 'generate';
    case 'review':
      return 'review';
    case 'rendering':
    case 'done':
      return 'render';
    default:
      return 'upload';
  }
}
