'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';
import { Filter, RefreshCw, Search, X } from 'lucide-react';
import JobDrawer from '@/components/JobDrawer';
import StatusPill from '@/components/StatusPill';
import { api } from '@/lib/api';
import type { Job, JobStatus, ListJobsResp } from '@/lib/types';
import { formatTime, shortId, timeAgo } from '@/lib/format';

const ALL_STATUSES: JobStatus[] = [
  'scheduled', 'queued', 'running', 'succeeded', 'failed', 'dead_letter', 'cancelled',
];

const PAGE_SIZE = 100;

// Jobs list — the primary operator surface. Dense table, click a row to open
// the right-side drawer. Polls every 4 s so a queue full of running jobs feels live.
export default function JobsPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [statuses, setStatuses] = useState<JobStatus[]>([]);
  const [queue, setQueue] = useState('');
  const [jobType, setJobType] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);

  // Selection
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const tickRef = useRef<number>(0);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (statuses.length) p.set('status', statuses.join(','));
    if (queue.trim()) p.set('queue', queue.trim());
    if (jobType.trim()) p.set('type', jobType.trim());
    if (search.trim()) p.set('q', search.trim());
    p.set('limit', String(PAGE_SIZE));
    p.set('offset', String(offset));
    return p.toString();
  }, [statuses, queue, jobType, search, offset]);

  async function load(showSpinner = false) {
    if (showSpinner) setLoading(true);
    try {
      const r = await api.get<ListJobsResp>(`/api/jobs?${query}`);
      setJobs(r.jobs || []);
      setTotal(r.total || 0);
      setError(null);
    } catch (e: any) {
      setError(e.message || 'failed to load jobs');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setLoading(true);
    load(true);
    const t = setInterval(() => { tickRef.current++; load(false); }, 4000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  function toggleStatus(s: JobStatus) {
    setOffset(0);
    setStatuses((prev) => prev.includes(s) ? prev.filter((x) => x !== s) : [...prev, s]);
  }
  function clearFilters() {
    setStatuses([]); setQueue(''); setJobType(''); setSearch(''); setOffset(0);
  }
  const anyFilter = statuses.length > 0 || queue || jobType || search;

  return (
    <main className="px-5 py-4">
      {/* Filter bar */}
      <div className="panel mb-3 flex flex-col gap-2 px-3 py-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-slate-500">
            <Filter className="h-3 w-3" /> Status
          </span>
          {ALL_STATUSES.map((s) => {
            const active = statuses.includes(s);
            return (
              <button
                key={s}
                onClick={() => toggleStatus(s)}
                className={clsx(
                  'rounded border px-2 py-0.5 font-mono text-[10px] uppercase tracking-wider transition-colors',
                  active
                    ? 'border-amber-500/60 bg-amber-500/10 text-amber-300'
                    : 'border-slate-800 bg-slate-900/50 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                )}
              >
                {s.replace('_', '·')}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <FilterInput
            placeholder="queue"
            value={queue}
            onChange={(v) => { setOffset(0); setQueue(v); }}
          />
          <FilterInput
            placeholder="type"
            value={jobType}
            onChange={(v) => { setOffset(0); setJobType(v); }}
          />
          <div className="relative">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
            <input
              className="input w-44 py-1 pl-7"
              placeholder="search id / payload"
              value={search}
              onChange={(e) => { setOffset(0); setSearch(e.target.value); }}
            />
          </div>
          {anyFilter && (
            <button onClick={clearFilters} className="btn-ghost btn-xs" title="Clear filters">
              <X className="h-3 w-3" /> Clear
            </button>
          )}
          <button onClick={() => load(true)} className="btn-ghost btn-xs" title="Refresh now">
            <RefreshCw className={clsx('h-3 w-3', loading && 'animate-spin')} />
          </button>
        </div>
      </div>

      {error && (
        <div className="panel mb-3 border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="panel overflow-hidden">
        <div className="max-h-[calc(100vh-220px)] overflow-auto">
          <table className="data-table">
            <thead>
              <tr>
                <th className="w-[110px]">ID</th>
                <th>Type</th>
                <th className="w-[110px]">Queue</th>
                <th className="w-[100px]">Status</th>
                <th className="w-[60px] text-right">Prio</th>
                <th className="w-[70px] text-right">Attempts</th>
                <th className="w-[140px]">Run at</th>
                <th className="w-[120px]">Updated</th>
                <th>Last error</th>
              </tr>
            </thead>
            <tbody>
              {jobs.length === 0 && !loading ? (
                <tr><td colSpan={9} className="px-3 py-10 text-center font-mono text-xs text-slate-500">
                  {anyFilter ? 'No jobs match these filters.' : 'No jobs yet — click ENQUEUE to add one.'}
                </td></tr>
              ) : (
                jobs.map((j) => (
                  <tr
                    key={j.id}
                    onClick={() => setSelectedId(j.id)}
                    className={clsx(selectedId === j.id && 'selected')}
                  >
                    <td><code className="font-mono text-[11px] text-amber-300">{shortId(j.id, 10)}</code></td>
                    <td className="font-mono text-slate-200">{j.type}</td>
                    <td className="text-slate-400">{j.queue}</td>
                    <td><StatusPill status={j.status} /></td>
                    <td className="text-right tabular-nums text-slate-300">{j.priority}</td>
                    <td className="text-right tabular-nums">
                      <span className={clsx(
                        j.attempts >= j.max_attempts ? 'text-red-300' : 'text-slate-300'
                      )}>
                        {j.attempts}/{j.max_attempts}
                      </span>
                    </td>
                    <td className="tabular-nums text-slate-400" title={formatTime(j.run_at)}>
                      {timeAgo(j.run_at)}
                    </td>
                    <td className="tabular-nums text-slate-500" title={formatTime(j.updated_at)}>
                      {timeAgo(j.updated_at)}
                    </td>
                    <td className="max-w-md truncate text-red-300/90" title={j.last_error || ''}>
                      {j.last_error || ''}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Footer / pagination */}
        <div className="flex items-center justify-between border-t border-slate-800 px-3 py-2 font-mono text-[11px] text-slate-500">
          <span>
            {loading ? 'Loading…' : (
              <>Showing <span className="text-slate-300">{jobs.length}</span> of <span className="text-slate-300">{total}</span></>
            )}
          </span>
          <div className="flex items-center gap-2">
            <button
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE_SIZE))}
              className="btn-ghost btn-xs"
            >
              ‹ Prev
            </button>
            <span className="tabular-nums">
              {Math.floor(offset / PAGE_SIZE) + 1} / {Math.max(1, Math.ceil(total / PAGE_SIZE))}
            </span>
            <button
              disabled={offset + PAGE_SIZE >= total}
              onClick={() => setOffset(offset + PAGE_SIZE)}
              className="btn-ghost btn-xs"
            >
              Next ›
            </button>
          </div>
        </div>
      </div>

      <JobDrawer
        jobId={selectedId}
        onClose={() => setSelectedId(null)}
        onMutate={() => load(false)}
      />
    </main>
  );
}

function FilterInput({
  value, onChange, placeholder,
}: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <input
      className="input w-32 py-1"
      placeholder={placeholder}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}
