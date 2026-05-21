'use client';

import { useEffect, useState } from 'react';
import { Clock, Pencil, Plus, Power, RefreshCw, Trash2 } from 'lucide-react';
import clsx from 'clsx';
import Modal from '@/components/Modal';
import ConfirmModal from '@/components/ConfirmModal';
import { api } from '@/lib/api';
import type { CronSchedule } from '@/lib/types';
import { formatTime, timeAgo } from '@/lib/format';

interface FormState {
  id?: string;
  name: string;
  expression: string;
  job_type: string;
  queue: string;
  priority: number;
  max_attempts: number;
  payload: string;
  enabled: boolean;
}

const EMPTY: FormState = {
  name: '', expression: '*/5 * * * *', job_type: '', queue: 'default',
  priority: 5, max_attempts: 5, payload: '{}', enabled: true,
};

// Cron schedules — fire jobs on a recurring schedule. Standard 5-field
// cron expressions, parsed/validated by robfig/cron/v3 on the backend.
export default function CronsPage() {
  const [items, setItems] = useState<CronSchedule[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<FormState | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<CronSchedule | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(spin = false) {
    if (spin) setLoading(true);
    try {
      const r = await api.get<CronSchedule[]>('/api/crons');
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
    const t = setInterval(() => load(false), 6000);
    return () => clearInterval(t);
  }, []);

  function startCreate() {
    setSaveError(null);
    setEditing({ ...EMPTY });
  }
  function startEdit(c: CronSchedule) {
    setSaveError(null);
    setEditing({
      id: c.id, name: c.name, expression: c.expression, job_type: c.job_type,
      queue: c.queue, priority: c.priority, max_attempts: c.max_attempts,
      payload: c.payload, enabled: c.enabled,
    });
  }

  async function save() {
    if (!editing) return;
    setSaveError(null);
    try {
      // Validate JSON locally before round-tripping
      try { JSON.parse(editing.payload || '{}'); }
      catch { throw new Error('payload is not valid JSON'); }

      if (editing.id) {
        await api.patch(`/api/crons/${editing.id}`, {
          name: editing.name, expression: editing.expression, job_type: editing.job_type,
          queue: editing.queue, priority: editing.priority, max_attempts: editing.max_attempts,
          payload: editing.payload, enabled: editing.enabled,
        });
      } else {
        await api.post('/api/crons', {
          name: editing.name, expression: editing.expression, job_type: editing.job_type,
          queue: editing.queue, priority: editing.priority, max_attempts: editing.max_attempts,
          payload: editing.payload, enabled: editing.enabled,
        });
      }
      setEditing(null);
      await load(false);
    } catch (e: any) {
      setSaveError(e.message);
    }
  }

  async function toggleEnabled(c: CronSchedule) {
    try {
      await api.patch(`/api/crons/${c.id}`, {
        name: c.name, expression: c.expression, job_type: c.job_type,
        queue: c.queue, priority: c.priority, max_attempts: c.max_attempts,
        payload: c.payload, enabled: !c.enabled,
      });
      await load(false);
    } catch (e: any) {
      alert(e.message);
    }
  }
  async function remove() {
    if (!confirmDelete) return;
    try {
      await api.del(`/api/crons/${confirmDelete.id}`);
      setConfirmDelete(null);
      await load(false);
    } catch (e: any) {
      alert(e.message);
    }
  }

  return (
    <main className="px-5 py-4">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Clock className="h-5 w-5 text-amber-400" />
          <div>
            <h1 className="font-mono text-sm uppercase tracking-wider text-slate-300">Cron schedules</h1>
            <p className="font-sans text-xs text-slate-500">
              Recurring schedules — each fires a fresh job on every match. Disable to pause without losing the row.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => load(true)} className="btn-ghost btn-xs">
            <RefreshCw className={clsx('h-3 w-3', loading && 'animate-spin')} />
          </button>
          <button onClick={startCreate} className="btn-primary">
            <Plus className="h-3 w-3" /> New cron
          </button>
        </div>
      </div>

      {error && (
        <div className="panel mb-3 border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
          {error}
        </div>
      )}

      <div className="panel overflow-hidden">
        <table className="data-table">
          <thead>
            <tr>
              <th>Name</th>
              <th className="w-[140px]">Expression</th>
              <th>Job type</th>
              <th className="w-[110px]">Queue</th>
              <th className="w-[60px] text-right">Prio</th>
              <th className="w-[140px]">Last fired</th>
              <th className="w-[140px]">Next fire</th>
              <th className="w-[80px]">Status</th>
              <th className="w-[120px]"></th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 && !loading ? (
              <tr><td colSpan={9} className="px-3 py-10 text-center font-mono text-xs text-slate-500">
                No cron schedules yet. Click NEW CRON to add one.
              </td></tr>
            ) : (
              items.map((c) => (
                <tr key={c.id} className="cursor-default hover:bg-slate-900/40">
                  <td className="font-mono text-slate-200">{c.name}</td>
                  <td><code className="font-mono text-[11px] text-amber-300">{c.expression}</code></td>
                  <td className="font-mono text-slate-300">{c.job_type}</td>
                  <td className="text-slate-400">{c.queue}</td>
                  <td className="text-right tabular-nums text-slate-400">{c.priority}</td>
                  <td className="text-slate-400" title={c.last_fired_at ? formatTime(c.last_fired_at) : ''}>
                    {c.last_fired_at ? timeAgo(c.last_fired_at) : '—'}
                  </td>
                  <td className="text-slate-300" title={c.next_fire_at ? formatTime(c.next_fire_at) : ''}>
                    {c.next_fire_at ? timeAgo(c.next_fire_at) : '—'}
                  </td>
                  <td>
                    <span className={clsx('pill', c.enabled ? 'pill-running' : 'pill-cancelled')}>
                      <span className={clsx('mr-1 inline-block h-1.5 w-1.5 rounded-full',
                        c.enabled ? 'bg-blue-400' : 'bg-slate-500'
                      )} />
                      {c.enabled ? 'on' : 'off'}
                    </span>
                  </td>
                  <td>
                    <div className="flex items-center gap-1">
                      <button onClick={() => toggleEnabled(c)} className="btn-ghost btn-xs" title={c.enabled ? 'Disable' : 'Enable'}>
                        <Power className="h-3 w-3" />
                      </button>
                      <button onClick={() => startEdit(c)} className="btn-ghost btn-xs" title="Edit">
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button onClick={() => setConfirmDelete(c)} className="btn-ghost btn-xs text-red-400" title="Delete">
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <Modal
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.id ? 'Edit cron schedule' : 'New cron schedule'}
        size="lg"
      >
        {editing && (
          <form
            onSubmit={(e) => { e.preventDefault(); save(); }}
            className="space-y-3"
          >
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">Name</label>
                <input
                  className="input" required
                  value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="Nightly digest"
                />
              </div>
              <div>
                <label className="label">Expression (cron)</label>
                <input
                  className="input font-mono" required
                  value={editing.expression}
                  onChange={(e) => setEditing({ ...editing, expression: e.target.value })}
                  placeholder="*/5 * * * *"
                />
              </div>
              <div>
                <label className="label">Job type</label>
                <input
                  className="input font-mono" required
                  value={editing.job_type}
                  onChange={(e) => setEditing({ ...editing, job_type: e.target.value })}
                  placeholder="send_email"
                />
              </div>
              <div>
                <label className="label">Queue</label>
                <input
                  className="input"
                  value={editing.queue}
                  onChange={(e) => setEditing({ ...editing, queue: e.target.value })}
                />
              </div>
              <div>
                <label className="label">Priority</label>
                <input
                  type="number" className="input tabular-nums"
                  value={editing.priority}
                  onChange={(e) => setEditing({ ...editing, priority: parseInt(e.target.value) || 0 })}
                />
              </div>
              <div>
                <label className="label">Max attempts</label>
                <input
                  type="number" min={1} className="input tabular-nums"
                  value={editing.max_attempts}
                  onChange={(e) => setEditing({ ...editing, max_attempts: parseInt(e.target.value) || 1 })}
                />
              </div>
            </div>
            <div>
              <label className="label">Payload (JSON)</label>
              <textarea
                rows={5} className="input font-mono"
                value={editing.payload}
                onChange={(e) => setEditing({ ...editing, payload: e.target.value })}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={editing.enabled}
                onChange={(e) => setEditing({ ...editing, enabled: e.target.checked })}
              />
              Enabled
            </label>

            {saveError && (
              <div className="border border-red-900/60 bg-red-950/30 px-3 py-2 font-mono text-xs text-red-300">
                {saveError}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditing(null)} className="btn-ghost">Cancel</button>
              <button type="submit" className="btn-primary">{editing.id ? 'Save changes' : 'Create'}</button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmModal
        open={confirmDelete !== null}
        title="Delete cron schedule"
        message={confirmDelete ? <>Permanently delete the cron <code>{confirmDelete.name}</code>? Already-enqueued jobs from this schedule are unaffected.</> : null}
        confirmLabel="Delete"
        destructive
        onCancel={() => setConfirmDelete(null)}
        onConfirm={remove}
      />
    </main>
  );
}
