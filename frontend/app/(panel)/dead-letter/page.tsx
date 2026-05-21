'use client';

import { useEffect, useState } from 'react';
import { RefreshCw, Skull, RotateCcw, Search } from 'lucide-react';
import clsx from 'clsx';
import ConfirmModal from '@/components/ConfirmModal';
import JobDrawer from '@/components/JobDrawer';
import { api } from '@/lib/api';
import type { Job, ListJobsResp } from '@/lib/types';
import { formatTime, shortId, timeAgo } from '@/lib/format';

// Dead-letter — terminal jobs that exhausted all attempts. Operator can
// requeue individually or bulk-requeue by queue.
export default function DeadLetterPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [queue, setQueue] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [confirmRequeueAll, setConfirmRequeueAll] = useState(false);
  const [confirmRequeueOne, setConfirmRequeueOne] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(spin = false) {
    if (spin) setLoading(true);
    try {
      const p = new URLSearchParams();
      if (queue.trim()) p.set('queue', queue.trim());
      if (search.trim()) p.set('q', search.trim());
      const r = await api.get<ListJobsResp>(`/api/dlq?${p.toString()}`);
      setJobs(r.jobs || []);
      setTotal(r.total || 0);
      setError(null);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(true);
    const t = setInterval(() => load(false), 5000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, search]);

  async function requeueAll() {
    try {
      const p = new URLSearchParams();
      if (queue.trim()) p.set('queue', queue.trim());
      const r = await api.post<{ requeued: number }>(`/api/dlq/requeue-all?${p.toString()}`);
      alert(`Requeued ${r.requeued} job${r.requeued === 1 ? '' : 's'}.`);
      await load(false);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setConfirmRequeueAll(false);
    }
  }
  async function requeueOne(id: string) {
    try {
      await api.post(`/api/dlq/${id}/requeue`);
      await load(false);
    } catch (e: any) {
      alert(e.message);
    } finally {
      setConfirmRequeueOne(null);
    }
  }

  return (
    <main className="px-5 py-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Skull className="h-5 w-5 text-fuchsia-400" />
          <div>
            <h1 className="font-mono text-sm uppercase tracking-wider text-slate-300">Dead-letter queue</h1>
            <p className="font-sans text-xs text-slate-500">
              Jobs that hit <code className="text-slate-300">max_attempts</code> and stopped retrying. Requeue to reset attempts to 0 and run immediately.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setConfirmRequeueAll(true)}
            disabled={total === 0}
            className="btn-secondary"
          >
            <RotateCcw className="h-3 w-3" /> Requeue all{queue ? ` in "${queue}"` : ''}
          </button>
        </div>
      </div>

      <div className="panel mb-3 flex flex-wrap items-center gap-2 px-3 py-2">
        <input
          className="input w-40 py-1"
          placeholder="queue filter"
          value={queue}
          onChange={(e) => setQueue(e.target.value)}
        />
        <div className="relative flex-1 max-w-xs">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
          <input
            className="input w-full py-1 pl-7"
            placeholder="search id / payload / error"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <button onClick={() => load(true)} className="btn-ghost btn-xs ml-auto">
          <RefreshCw className={clsx('h-3 w-3', loading && 'animate-spin')} />
        </button>
      </div>

      {error && (
        <div className="panel mb-3 border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="panel overflow-hidden">
        <div className="max-h-[calc(100vh-260px)] overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-[110px]">ID</th>
                <th>Type</th>
                <th className="w-[110px]">Queue</th>
                <th className="w-[80px] text-right">Attempts</th>
                <th className="w-[140px]">Died</th>
                <th>Last error</th>
                <th className="w-[100px]"></th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 && !loading ? (
                <tr><td colSpan={7} className="px-3 py-10 text-center font-mono text-xs text-slate-500">
                  The dead-letter queue is empty. Nice.
                </td></tr>
              ) : (
                jobs.map((j) => (
                  <tr key={j.id} onClick={() => setSelectedId(j.id)}>
                    <td><code className="font-mono text-[11px] text-amber-300">{shortId(j.id, 10)}</code></td>
                    <td className="font-mono text-slate-200">{j.type}</td>
                    <td className="text-slate-400">{j.queue}</td>
                    <td className="text-right tabular-nums text-red-300">{j.attempts}/{j.max_attempts}</td>
                    <td className="text-slate-400" title={formatTime(j.completed_at)}>{timeAgo(j.completed_at)}</td>
                    <td className="max-w-md truncate text-red-300/90" title={j.last_error || ''}>{j.last_error || ''}</td>
                    <td onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => setConfirmRequeueOne(j.id)}
                        className="btn-ghost btn-xs"
                        title="Requeue"
                      >
                        <RotateCcw className="h-3 w-3" /> Requeue
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="border-t border-slate-800 px-3 py-2 font-mono text-[11px] text-slate-500">
          {loading ? 'Loading…' : <>{jobs.length} of {total} dead jobs</>}
        </div>
      </div>

      <JobDrawer
        jobId={selectedId}
        onClose={() => setSelectedId(null)}
        onMutate={() => load(false)}
      />

      <ConfirmModal
        open={confirmRequeueAll}
        title={queue ? `Requeue all dead jobs in "${queue}"` : 'Requeue all dead jobs'}
        message={<>Reset attempts to 0 on every dead-letter job{queue ? <> in <code>{queue}</code></> : ''} and run them immediately. They may fail again.</>}
        confirmLabel="Requeue all"
        onCancel={() => setConfirmRequeueAll(false)}
        onConfirm={requeueAll}
      />
      <ConfirmModal
        open={confirmRequeueOne !== null}
        title="Requeue job"
        message={<>Reset attempts and run this job immediately?</>}
        confirmLabel="Requeue"
        onCancel={() => setConfirmRequeueOne(null)}
        onConfirm={() => confirmRequeueOne && requeueOne(confirmRequeueOne)}
      />
    </main>
  );
}
