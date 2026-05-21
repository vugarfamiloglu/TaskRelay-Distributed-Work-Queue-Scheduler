import type { JobStatus } from '@/lib/types';
import clsx from 'clsx';

export default function StatusPill({ status }: { status: JobStatus }) {
  const isRunning = status === 'running';
  return (
    <span className={clsx(`pill-${status}`, isRunning && 'relative')}>
      {isRunning && (
        <span className="mr-0.5 inline-block h-1.5 w-1.5 rounded-full bg-blue-400 animate-pulse-blue" />
      )}
      {status.replace('_', '·')}
    </span>
  );
}
