'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Send, Zap } from 'lucide-react';
import { api } from '@/lib/api';
import type { Job } from '@/lib/types';
import { shortId } from '@/lib/format';

const PRESETS: { type: string; label: string; defaultPayload: string; description: string }[] = [
  { type: 'send_email', label: 'send_email', description: 'Mock email handler — logs and succeeds.', defaultPayload: JSON.stringify({ to: 'ops@example.com', subject: 'Hello from TaskRelay', body: 'It works.' }, null, 2) },
  { type: 'http_call',  label: 'http_call',  description: 'GET an URL and store the status code.', defaultPayload: JSON.stringify({ url: 'https://httpbin.org/status/200' }, null, 2) },
  { type: 'compute',    label: 'compute',    description: 'Burn CPU for N ms — useful for showing live workers.', defaultPayload: JSON.stringify({ duration_ms: 1500 }, null, 2) },
  { type: 'flaky_demo', label: 'flaky_demo', description: 'Fails ~70% of the time. Great for watching retry + DLQ behavior.', defaultPayload: JSON.stringify({ fail_rate: 0.7 }, null, 2) },
];

// Enqueue — operator submits a job by hand. Presets pre-fill payload for the
// built-in demo handlers; custom type is allowed too.
export default function EnqueuePage() {
  const router = useRouter();

  const [jobType, setJobType] = useState<string>('send_email');
  const [queue, setQueue] = useState('default');
  const [priority, setPriority] = useState(5);
  const [maxAttempts, setMaxAttempts] = useState(5);
  const [payload, setPayload] = useState<string>(PRESETS[0].defaultPayload);
  const [runAt, setRunAt] = useState<string>(''); // ISO datetime-local; empty = now
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<Job | null>(null);

  function applyPreset(t: string) {
    const p = PRESETS.find((x) => x.type === t);
    if (p) {
      setJobType(p.type);
      setPayload(p.defaultPayload);
    } else {
      setJobType(t);
    }
  }

  async function submit() {
    setError(null);
    setSubmitting(true);
    try {
      let parsed: any;
      try { parsed = JSON.parse(payload || '{}'); }
      catch { throw new Error('payload is not valid JSON'); }

      const body: any = {
        type: jobType.trim(),
        queue: queue.trim() || 'default',
        priority,
        max_attempts: maxAttempts,
        payload: parsed,
      };
      if (runAt) body.run_at = new Date(runAt).toISOString();

      const job = await api.post<Job>('/api/jobs', body);
      setCreated(job);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSubmitting(false);
    }
  }

  function resetForAnother() {
    setCreated(null);
    setError(null);
  }

  return (
    <main className="mx-auto max-w-3xl px-5 py-6">
      <button
        onClick={() => router.push('/jobs')}
        className="mb-3 inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider text-slate-500 hover:text-slate-200"
      >
        <ArrowLeft className="h-3 w-3" /> Back to jobs
      </button>

      <div className="mb-4 flex items-center gap-2">
        <Zap className="h-5 w-5 text-amber-400" />
        <div>
          <h1 className="font-mono text-sm uppercase tracking-wider text-slate-300">Enqueue job</h1>
          <p className="font-sans text-xs text-slate-500">
            Hand-submit a job. It joins the queue under your priority and runs as soon as a worker is free.
          </p>
        </div>
      </div>

      {created ? (
        <div className="panel border-emerald-700/40 p-4">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
            <div className="flex-1">
              <div className="font-mono text-sm text-emerald-300">Job enqueued</div>
              <p className="mt-1 font-sans text-xs text-slate-400">
                Status: <span className="font-mono text-slate-200">{created.status}</span> · ID:&nbsp;
                <code className="font-mono text-amber-300">{shortId(created.id, 16)}</code>
              </p>
              <div className="mt-3 flex gap-2">
                <button onClick={() => router.push('/jobs')} className="btn-primary">View in jobs</button>
                <button onClick={resetForAnother} className="btn-secondary">Submit another</button>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <form
          onSubmit={(e) => { e.preventDefault(); submit(); }}
          className="space-y-4"
        >
          {/* Presets */}
          <div className="panel p-3">
            <div className="mb-2 font-mono text-[10px] uppercase tracking-wider text-slate-500">Built-in handler presets</div>
            <div className="grid gap-2 sm:grid-cols-2">
              {PRESETS.map((p) => (
                <button
                  key={p.type}
                  type="button"
                  onClick={() => applyPreset(p.type)}
                  className={`panel cursor-pointer p-2.5 text-left transition-colors hover:border-amber-500/60 ${
                    jobType === p.type ? 'border-amber-500/60 bg-amber-500/5' : ''
                  }`}
                >
                  <div className="font-mono text-xs text-amber-300">{p.label}</div>
                  <div className="mt-0.5 font-sans text-[11px] text-slate-400">{p.description}</div>
                </button>
              ))}
            </div>
          </div>

          {/* Core fields */}
          <div className="panel p-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className="label">Job type</label>
                <input
                  className="input font-mono"
                  required
                  value={jobType}
                  onChange={(e) => setJobType(e.target.value)}
                  placeholder="send_email"
                />
                <p className="mt-1 text-[11px] text-slate-500">
                  Must match a registered handler on the backend.
                </p>
              </div>
              <div>
                <label className="label">Queue</label>
                <input
                  className="input"
                  value={queue}
                  onChange={(e) => setQueue(e.target.value)}
                  placeholder="default"
                />
              </div>
              <div>
                <label className="label">Priority (lower runs first)</label>
                <input
                  type="number"
                  className="input tabular-nums"
                  value={priority}
                  onChange={(e) => setPriority(parseInt(e.target.value) || 0)}
                />
              </div>
              <div>
                <label className="label">Max attempts</label>
                <input
                  type="number"
                  min={1}
                  className="input tabular-nums"
                  value={maxAttempts}
                  onChange={(e) => setMaxAttempts(parseInt(e.target.value) || 1)}
                />
              </div>
              <div className="sm:col-span-2">
                <label className="label">Run at (optional — leave blank for "now")</label>
                <input
                  type="datetime-local"
                  className="input"
                  value={runAt}
                  onChange={(e) => setRunAt(e.target.value)}
                />
              </div>
            </div>
          </div>

          {/* Payload */}
          <div className="panel p-4">
            <label className="label">Payload (JSON)</label>
            <textarea
              rows={10}
              className="input font-mono text-[12px] leading-relaxed"
              value={payload}
              onChange={(e) => setPayload(e.target.value)}
            />
            <p className="mt-1 text-[11px] text-slate-500">
              Sent to the handler as <code>job.payload</code>. Must parse as JSON.
            </p>
          </div>

          {error && (
            <div className="panel border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => router.push('/jobs')} className="btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="btn-primary">
              <Send className="h-3 w-3" /> {submitting ? 'Enqueueing…' : 'Enqueue'}
            </button>
          </div>
        </form>
      )}
    </main>
  );
}
