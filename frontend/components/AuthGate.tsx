'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getToken } from '@/lib/auth';

export default function AuthGate({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!getToken()) { router.replace('/sign-in'); return; }
    setReady(true);
  }, [router]);
  if (!ready) return <div className="flex h-screen items-center justify-center font-mono text-xs text-slate-500">LOADING...</div>;
  return <>{children}</>;
}
