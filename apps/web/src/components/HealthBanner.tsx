import { useEffect, useState } from 'react';
import { api } from '../lib/api.ts';

/** แถบเตือนเมื่อเครื่องยังขาดโปรแกรมที่ต้องใช้ */
export function HealthBanner() {
  const [missing, setMissing] = useState<string[]>([]);
  useEffect(() => {
    api
      .health()
      .then((h) =>
        setMissing(
          Object.entries(h)
            .filter(([k, v]) => !v.ok && k !== 'claude')
            .map(([, v]) => v.message ?? ''),
        ),
      )
      .catch((e: Error) => setMissing([e.message]));
  }, []);
  if (!missing.length) return null;
  return (
    <div className="border-b border-amber-200 bg-amber-50 px-6 py-2 text-sm text-amber-900">
      <strong>เครื่องยังไม่พร้อม:</strong> {missing.join(' · ')}
    </div>
  );
}
