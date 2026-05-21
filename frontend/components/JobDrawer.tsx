'use client';

import { useEffect, useState } from 'react';
import { Ban, RefreshCw, Trash2, X } from 'lucide-react';
import { api } from '@/lib/api';
import type { Job, JobAttempt } from '@/lib/types';
import { formatMs, formatTime, shortId, timeAgo } from '@/lib/format';
import StatusPill from './StatusPill';
import ConfirmModal from './ConfirmModal';

interface Props {
  jobId: string | null;
  onClose: () => void;
  onMutate: () => void;
}

// Right-side slide-over drawer. Replaces the "navigate to a new page" pattern.
// You stay on the table; the detail slides in over the right third.
export default function JobDrawer({ jobId, onClose, onMutate }: Props) {
  const [job, setJob] = useState<Job | null>(null);
  const [attempts, setAttempts] = useState<JobAttempt[]>([]);
  const [confirmAction, setConfirmAction] = useState<null | 'cancel' | 'retry' | 'delete'>(null);

  useEffect(() => {
    if (!jobId) return;
    let alive = true;
    async function load() {
      try {
        const r = await api.get<{ job: Job; attempts: JobAttempt[] }>(`/api/jobs/${jobId}`);
        if (alive) { setJob(r.job); setAttempts(r.attempts || []); }
      } catch { /* ignore */ }
    }
    load();
    const t = setInterval(load, 4000);
    return () => { alive = false; clearInterval(t); };
  }, [jobId]);

  if (!jobId) return null;

  async function act() {
    if (!job || !confirmAction) return;
    try {
      if (confirmAction === 'cancel') await api.post(`/api/jobs/${job.id}/cancel`);
      if (confirmAction === 'retry')  await api.post(`/api/jobs/${job.id}/retry`);
      if (confirmAction === 'delete') { await api.del(`/api/jobs/${job.id}`); onClose(); }
      onMutate();
    } catch (e: any) {
      alert(e.message);
    } finally {
      setConfirmAction(null);
    }
  }

  return (
    <>
      <div className="fixed inset-0 z-30" onClick={onClose}>
        <div className="absolute inset-0 bg-black/40" />
        <aside
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-0 flex h-full w-full max-w-2xl flex-col border-l border-slate-800 bg-slate-950 shadow-2xl animate-slide-right"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
            <div className="flex items-center gap-3">
              <span className="font-mono text-[10px] uppercase tracking-wider text-slate-500">JOB</span>
              <code className="font-mono text-sm text-amber-300">{job ? shortId(job.id, 12) : shortId(jobId, 12)}</code>
              {job && <StatusPill status={job.status} />}
            </div>
            <button onClick={onClose} className="btn-ghost btn-xs"><X className="h-3.5 w-3.5" /></button>
          </div>

          {!job ? (
            <div className="p-6 text-center font-mono text-xs text-slate-500">LOADING...</div>
          ) : (
            <div className="flex-1 overflow-y-auto">
              {/* Action strip */}
              <div className="flex items-center gap-2 border-b border-slate-800 px-4 py-3">
                {(job.status === 'queued' || job.status === 'scheduled') && (
                  <button onClick={() => setConfirmAction('cancel')} className="btn-secondary">
                    <Ban className="h-3.5 w-3.5" /> Cancel
                  </button>
                )}
                {(job.status === 'failed' || job.status === 'dead_letter' || job.status === 'succeeded' || job.status === 'cancelled') && (
                  <button onClick={() => setConfirmAction('retry')} className="btn-secondary">
                    <RefreshCw className="h-3.5 w-3.5" /> Retry
                  </button>
                )}
                <button onClick={() => setConfirmAction('delete')} className="btn-ghost text-red-400">
                  <Trash2 className="h-3.5 w-3.5" /> Delete
                </button>
              </div>

              {/* Meta grid */}
              <dl className="grid grid-cols-2 gap-x-6 gap-y-2 border-b border-slate-800 px-4 py-4 font-mono text-xs">
                <Meta label="Type" value={job.type} />
                <Meta label="Queue" value={job.queue} />
                <Meta label="Priority" value={String(job.priority)} />
                <Meta label="Attempts" value={`${job.attempts} / ${job.max_attempts}`} />
                <Meta label="Run at" value={formatTime(job.run_at)} />
                <Meta label="Started" value={job.started_at ? formatTime(job.started_at) : '—'} />
                <Meta label="Completed" value={job.completed_at ? formatTime(job.completed_at) : '—'} />
                <Meta label="Worker" value={job.worker_id ? shortId(job.worker_id, 16) : '—'} />
                {job.last_error && <Meta label="Last error" value={job.last_error} className="col-span-2 text-red-300" />}
              </dl>

              {/* Payload */}
              <div className="border-b border-slate-800 p-4">
                <div className="mb-1 font-mono text-[10px] uppercase tracking-wider text-slate-500">Payload</div>
                <pre className="code-block whitespace-pre-wrap">{formatJson(job.payload)}</pre>
              </div>

              {/* Attempts */}
              <div className="p-4">
                <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">
                  Attempts ({attempts.length})
                </div>
                {attempts.length === 0 ? (
                  <p className="font-sans text-sm text-slate-500">No attempts yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {attempts.map((a) => (
                      <li key={a.id} className="panel p-3">
                        <div className="flex items-center justify-between font-mono text-xs">
                          <div className="flex items-center gap-2">
                            <span className="text-slate-500">#{a.attempt}</span>
                            <StatusPill status={a.status as any} />
                          </div>
                          <span className="text-slate-500">{formatMs(a.duration_ms)} · {timeAgo(a.ended_at)}</span>
                        </div>
                        {a.error && (
                          <pre className="mt-2 code-block whitespace-pre-wrap text-red-300">{a.error}</pre>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      <ConfirmModal
        open={confirmAction !== null}
        title={confirmAction === 'delete' ? 'Delete job' : confirmAction === 'cancel' ? 'Cancel job' : 'Retry job'}
        message={
          confirmAction === 'delete'
            ? <>Permanently remove this job and its attempt history? This can&apos;t be undone.</>
            : confirmAction === 'cancel'
              ? <>Mark this job as cancelled? It won&apos;t run.</>
              : <>Reset attempts and requeue this job to run immediately?</>
        }
        confirmLabel={confirmAction === 'delete' ? 'Delete' : confirmAction === 'cancel' ? 'Cancel job' : 'Retry'}
        destructive={confirmAction === 'delete' || confirmAction === 'cancel'}
        onCancel={() => setConfirmAction(null)}
        onConfirm={act}
      />
    </>
  );
}

function Meta({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <>
      <dt className="text-[10px] uppercase tracking-wider text-slate-500">{label}</dt>
      <dd className={`tabular-nums ${className}`}>{value}</dd>
    </>
  );
}

function formatJson(s: string): string {
  try { return JSON.stringify(JSON.parse(s), null, 2); } catch { return s; }
}
