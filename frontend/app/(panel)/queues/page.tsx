'use client';

import { useEffect, useState } from 'react';
import { Pause, Play, RefreshCw, Skull, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import ConfirmModal from '@/components/ConfirmModal';
import { api } from '@/lib/api';
import type { QueueSummary } from '@/lib/types';

type Action = { kind: 'pause' | 'resume' | 'drain'; name: string } | null;

// Queues — operator dashboard for paused/active state, throughput counters,
// and bulk drain. Layout is a flat grid of "panel" tiles (no rounded cards).
export default function QueuesPage() {
  const [items, setItems] = useState<QueueSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [action, setAction] = useState<Action>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(spin = false) {
    if (spin) setLoading(true);
    try {
      const r = await api.get<QueueSummary[]>('/api/queues');
      setItems(r || []);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(true);
    const t = setInterval(() => load(false), 4000);
    return () => clearInterval(t);
  }, []);

  async function applyAction() {
    if (!action) return;
    try {
      if (action.kind === 'pause')  await api.post(`/api/queues/${encodeURIComponent(action.name)}/pause`);
      if (action.kind === 'resume') await api.post(`/api/queues/${encodeURIComponent(action.name)}/resume`);
      if (action.kind === 'drain')  await api.post(`/api/queues/${encodeURIComponent(action.name)}/drain`);
      await load(false);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setAction(null);
    }
  }

  return (
    <main className="px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="font-mono text-sm uppercase tracking-wider text-slate-300">Queues</h1>
          <p className="font-sans text-xs text-slate-500">
            One row per named queue. Pause holds new claims; drain cancels every scheduled/queued job.
          </p>
        </div>
        <button onClick={() => load(true)} className="btn-ghost btn-xs">
          <RefreshCw className={clsx('h-3 w-3', loading && 'animate-spin')} /> Refresh
        </button>
      </div>

      {error && (
        <div className="panel mb-3 border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
          {error}
        </div>
      )}

      {items.length === 0 && !loading ? (
        <div className="panel px-4 py-10 text-center font-mono text-xs text-slate-500">
          No queues seen yet. Enqueue a job and a queue row will appear here.
        </div>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {items.map((q) => (
            <div key={q.name} className="panel p-4">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span className={clsx('dot', q.paused ? 'dot-warn' : 'dot-online')} />
                  <code className="font-mono text-sm font-semibold text-amber-300">{q.name}</code>
                  {q.paused && <span className="pill-cancelled">paused</span>}
                </div>
                <div className="flex items-center gap-1">
                  {q.paused ? (
                    <button onClick={() => setAction({ kind: 'resume', name: q.name })} className="btn-ghost btn-xs" title="Resume">
                      <Play className="h-3 w-3" />
                    </button>
                  ) : (
                    <button onClick={() => setAction({ kind: 'pause', name: q.name })} className="btn-ghost btn-xs" title="Pause">
                      <Pause className="h-3 w-3" />
                    </button>
                  )}
                  <button onClick={() => setAction({ kind: 'drain', name: q.name })} className="btn-ghost btn-xs text-red-400" title="Drain (cancel queued)">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>

              <dl className="grid grid-cols-2 gap-y-1 font-mono text-xs">
                <Stat label="Running"   value={q.running}   tone="blue" />
                <Stat label="Queued"    value={q.queued}    tone="amber" />
                <Stat label="Scheduled" value={q.scheduled} tone="violet" />
                <Stat label="DLQ"       value={q.dead_letter} tone="fuchsia" icon={<Skull className="h-3 w-3" />} />
              </dl>

              <div className="mt-3 grid grid-cols-2 gap-2 border-t border-slate-800 pt-3 font-mono text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">24h ok</span>
                  <span className="tabular-nums text-emerald-300">{q.succeeded_last_24h}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">24h fail</span>
                  <span className="tabular-nums text-red-300">{q.failed_last_24h}</span>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <ConfirmModal
        open={action !== null}
        title={
          action?.kind === 'pause'  ? `Pause queue "${action.name}"` :
          action?.kind === 'resume' ? `Resume queue "${action.name}"` :
          action ? `Drain queue "${action.name}"` : ''
        }
        message={
          action?.kind === 'pause'
            ? <>New jobs in this queue won&apos;t be claimed by workers until you resume it. In-flight jobs keep running.</>
            : action?.kind === 'resume'
              ? <>Workers will start picking up jobs from this queue again.</>
              : <>Cancel every <strong>queued</strong> and <strong>scheduled</strong> job in this queue. Running jobs are unaffected. This can&apos;t be undone.</>
        }
        confirmLabel={action?.kind === 'drain' ? 'Drain' : action?.kind === 'pause' ? 'Pause' : 'Resume'}
        destructive={action?.kind === 'drain' || action?.kind === 'pause'}
        onCancel={() => setAction(null)}
        onConfirm={applyAction}
      />
    </main>
  );
}

function Stat({
  label, value, tone, icon,
}: { label: string; value: number; tone: 'blue' | 'amber' | 'violet' | 'fuchsia'; icon?: React.ReactNode }) {
  const toneCls = {
    blue:    'text-blue-300',
    amber:   'text-amber-300',
    violet:  'text-violet-300',
    fuchsia: 'text-fuchsia-300',
  }[tone];
  return (
    <>
      <dt className="flex items-center gap-1 text-slate-500">{icon}{label}</dt>
      <dd className={clsx('text-right tabular-nums font-semibold', toneCls)}>{value}</dd>
    </>
  );
}
