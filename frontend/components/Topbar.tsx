'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState } from 'react';
import { Activity, Cpu, Clock, Layers, ListChecks, LogOut, Plus, Skull, Zap } from 'lucide-react';
import clsx from 'clsx';
import ConfirmModal from './ConfirmModal';
import { clearToken } from '@/lib/auth';

const tabs = [
  { href: '/jobs',        label: 'Jobs',        icon: ListChecks },
  { href: '/queues',      label: 'Queues',      icon: Layers },
  { href: '/crons',       label: 'Crons',       icon: Clock },
  { href: '/workers',     label: 'Workers',     icon: Cpu },
  { href: '/dead-letter', label: 'Dead-letter', icon: Skull },
];

interface Props {
  stats?: { running: number; queued: number; dead_letter: number };
}

// Top app bar — NOT a sidebar. This is the navigation pattern for this product.
// Logo + tabs on the left, system pulse + Enqueue button + sign-out on the right.
export default function Topbar({ stats }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [logoutOpen, setLogoutOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-slate-800 bg-slate-950/95 backdrop-blur">
        <div className="flex items-center justify-between gap-4 px-5 py-2.5">
          <div className="flex items-center gap-5">
            <Link href="/jobs" className="flex items-center gap-2 font-mono text-sm font-semibold text-amber-300">
              <Activity className="h-4 w-4" />
              TASK<span className="text-white">RELAY</span>
            </Link>

            <div className="hidden h-6 w-px bg-slate-800 md:block" />

            <nav className="flex items-center">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = pathname === t.href || pathname?.startsWith(t.href + '/');
                return (
                  <Link
                    key={t.href}
                    href={t.href}
                    className={clsx('tab', active && 'tab-active')}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {t.label}
                  </Link>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-3">
            {stats && (
              <div className="hidden items-center gap-3 font-mono text-[11px] md:flex">
                <Pulse label="RUN" value={stats.running} color="blue" pulse={stats.running > 0} />
                <Pulse label="QUE" value={stats.queued} color="amber" />
                <Pulse label="DLQ" value={stats.dead_letter} color="fuchsia" />
              </div>
            )}
            <Link href="/enqueue" className="btn-primary">
              <Plus className="h-3.5 w-3.5" /> Enqueue
            </Link>
            <button onClick={() => setLogoutOpen(true)} className="btn-ghost" title="Sign out">
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      <ConfirmModal
        open={logoutOpen}
        title="Sign out"
        message="Clear the admin token from this browser? You'll need it again to sign back in."
        confirmLabel="Sign out"
        destructive
        onCancel={() => setLogoutOpen(false)}
        onConfirm={() => { clearToken(); setLogoutOpen(false); router.replace('/sign-in'); }}
      />
    </>
  );
}

function Pulse({
  label, value, color, pulse,
}: { label: string; value: number; color: 'blue' | 'amber' | 'fuchsia'; pulse?: boolean }) {
  const dotCls = {
    blue:    'bg-blue-400',
    amber:   'bg-amber-400',
    fuchsia: 'bg-fuchsia-400',
  }[color];
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-slate-800 bg-slate-900/70 px-2 py-1 text-slate-300">
      <span className={clsx('h-1.5 w-1.5 rounded-full', dotCls, pulse && 'animate-pulse-blue')} />
      <span className="text-slate-500">{label}</span>
      <span className="tabular-nums text-slate-100">{value}</span>
    </span>
  );
}
