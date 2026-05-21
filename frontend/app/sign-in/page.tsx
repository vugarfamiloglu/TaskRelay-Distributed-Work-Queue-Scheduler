'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Activity, KeyRound } from 'lucide-react';
import { api, ApiError } from '@/lib/api';
import { setToken } from '@/lib/auth';

export default function SignInPage() {
  const router = useRouter();
  const [token, setTokenInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setLoading(true);
    // Verify the token by hitting an authed endpoint. We store the token first
    // so the api client picks it up automatically.
    setToken(token.trim());
    try {
      await api.get('/api/dashboard');
      router.replace('/jobs');
    } catch (err: any) {
      if (err instanceof ApiError && err.status === 401) {
        setError('Invalid admin token.');
      } else {
        setError(err.message ?? 'failed to verify token');
      }
      setLoading(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm animate-fade-in">
        <div className="mb-6 flex items-center justify-center gap-2 font-mono text-xl font-semibold text-amber-300">
          <Activity className="h-6 w-6" />
          TASK<span className="text-white">RELAY</span>
        </div>

        <form onSubmit={onSubmit} className="panel-padded space-y-4">
          <div>
            <h1 className="font-mono text-xs uppercase tracking-wider text-amber-300">Operator sign-in</h1>
            <p className="mt-1 font-sans text-sm text-slate-400">
              Paste the <code className="rounded bg-slate-800 px-1 text-amber-300">ADMIN_TOKEN</code> from the backend&apos;s env file.
            </p>
          </div>

          {error && (
            <div className="rounded border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="label">Admin token</label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-500" />
              <input
                type="password"
                required
                className="input pl-9"
                value={token}
                onChange={(e) => setTokenInput(e.target.value)}
                placeholder="ADMIN_TOKEN"
                autoFocus
                autoComplete="off"
              />
            </div>
          </div>

          <button type="submit" disabled={loading || !token.trim()} className="btn-primary w-full">
            {loading ? 'VERIFYING...' : 'SIGN IN'}
          </button>

          <p className="text-center text-[10px] uppercase tracking-wider text-slate-600">
            Single-operator tool · no accounts
          </p>
        </form>
      </div>
    </main>
  );
}
