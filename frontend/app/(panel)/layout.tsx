'use client';

import { useEffect, useState } from 'react';
import AuthGate from '@/components/AuthGate';
import Topbar from '@/components/Topbar';
import { api } from '@/lib/api';
import type { DashboardStats } from '@/lib/types';

export default function PanelLayout({ children }: { children: React.ReactNode }) {
  const [stats, setStats] = useState<DashboardStats | null>(null);

  useEffect(() => {
    async function load() {
      try {
        const s = await api.get<DashboardStats>('/api/dashboard');
        setStats(s);
      } catch { /* AuthGate handles 401 redirect */ }
    }
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, []);

  return (
    <AuthGate>
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <Topbar stats={stats ? { running: stats.running, queued: stats.queued, dead_letter: stats.dead_letter } : undefined} />
        <div>{children}</div>
      </div>
    </AuthGate>
  );
}
