import { format, formatDistanceToNow } from 'date-fns';

export function timeAgo(d: string | Date | undefined | null): string {
  if (!d) return '—';
  try { return formatDistanceToNow(new Date(d), { addSuffix: true }); } catch { return '—'; }
}
export function formatTime(d: string | Date | undefined | null, fmt = 'MMM d, HH:mm:ss'): string {
  if (!d) return '—';
  try { return format(new Date(d), fmt); } catch { return '—'; }
}
export function formatMs(ms: number | undefined | null): string {
  if (ms === undefined || ms === null) return '—';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  if (s < 60) return `${s.toFixed(s < 10 ? 2 : 1)}s`;
  const m = Math.floor(s / 60);
  const rs = Math.floor(s % 60);
  return `${m}m ${rs}s`;
}
export function shortId(id: string, n = 8): string {
  return id.length > n ? id.slice(0, n) : id;
}
