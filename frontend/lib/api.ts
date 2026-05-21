import { getToken } from './auth';

export const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:7700';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T = any>(path: string, init?: RequestInit & { auth?: boolean }): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(init?.headers as Record<string, string>),
  };
  if (init?.auth !== false) {
    const token = getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const res = await fetch(`${API_BASE}${path}`, { ...init, headers, cache: 'no-store' });
  const text = await res.text();
  const data = text ? safeJson(text) : null;
  if (!res.ok) {
    const msg = (data && (data.error || data.message)) || `request failed (${res.status})`;
    throw new ApiError(res.status, msg);
  }
  return data as T;
}
function safeJson(s: string): any { try { return JSON.parse(s); } catch { return s; } }

export const api = {
  get:   <T = any>(p: string, opts?: { auth?: boolean }) => request<T>(p, { method: 'GET', ...opts }),
  post:  <T = any>(p: string, body?: any, opts?: { auth?: boolean }) =>
    request<T>(p, { method: 'POST', body: JSON.stringify(body ?? {}), ...opts }),
  patch: <T = any>(p: string, body?: any) => request<T>(p, { method: 'PATCH', body: JSON.stringify(body ?? {}) }),
  del:   (p: string) => request<void>(p, { method: 'DELETE' }),
};
