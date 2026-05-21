'use client';

import { useEffect, useState } from 'react';
import { Cpu, RefreshCw } from 'lucide-react';
import clsx from 'clsx';
import { api } from '@/lib/api';
import type { Worker } from '@/lib/types';
import { formatTime, shortId, timeAgo } from '@/lib/format';

const STALE_AFTER_MS = 60_000; // matches default lease duration

// Workers — one row per process. Heartbeat freshness drives the status dot.
export default function WorkersPage() {
  const [items, setItems] = useState<Worker[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load(spin = false) {
    if (spin) setLoading(true);
    try {
      const r = await api.get<Worker[]>('/api/workers');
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

  const now = Date.now();

  return (
    <main className="px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <h1 className="font-mono text-sm uppercase tracking-wider text-slate-300">Workers</h1>
          <p className="font-sans text-xs text-slate-500">
            Live workers that have heart-beated recently. Stale workers (no beat for &gt;60 s) lose their leases on the next reaper tick.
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
          No workers checked in. Start the backend with WORKER_COUNT&gt;0 to see rows here.
        </div>
      ) : (
        <div className="panel overflow-hidden">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-[110px]">ID</th>
                <th>Hostname</th>
                <th className="w-[60px] text-right">PID</th>
                <th className="w-[110px]">Started</th>
                <th className="w-[110px]">Last seen</th>
                <th className="w-[110px]">Current job</th>
                <th className="w-[80px] text-right">Done</th>
                <th className="w-[80px]">Status</th>
              </tr>
            </thead>
            <tbody>
              {items.map((w) => {
                const last = new Date(w.last_seen_at).getTime();
                const age = now - last;
                const isStale = age > STALE_AFTER_MS;
                const isWarn = !isStale && age > STALE_AFTER_MS / 2;
                return (
                  <tr key={w.id} className="cursor-default hover:bg-slate-900/40">
                    <td><code className="font-mono text-[11px] text-amber-300">{shortId(w.id, 10)}</code></td>
                    <td className="flex items-center gap-1.5 font-mono text-slate-200">
                      <Cpu className="h-3 w-3 text-slate-500" /> {w.hostname}
                    </td>
                    <td className="text-right tabular-nums text-slate-400">{w.pid}</td>
                    <td className="text-slate-400" title={formatTime(w.started_at)}>{timeAgo(w.started_at)}</td>
                    <td className="tabular-nums text-slate-300" title={formatTime(w.last_seen_at)}>{timeAgo(w.last_seen_at)}</td>
                    <td>
                      {w.current_job_id
                        ? <code className="font-mono text-[11px] text-blue-300">{shortId(w.current_job_id, 10)}</code>
                        : <span className="text-slate-600">idle</span>}
                    </td>
                    <td className="text-right tabular-nums text-emerald-300">{w.jobs_completed}</td>
                    <td>
                      <span className={clsx('pill', {
                        'pill-succeeded': !isStale && !isWarn,
                        'pill-running': false,
                        'pill-cancelled': isStale,
                      })}>
                        <span className={clsx('mr-1 inline-block h-1.5 w-1.5 rounded-full',
                          isStale ? 'bg-slate-500' : isWarn ? 'bg-amber-400' : 'bg-emerald-400'
                        )} />
                        {isStale ? 'stale' : isWarn ? 'lag' : 'live'}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  );
}
