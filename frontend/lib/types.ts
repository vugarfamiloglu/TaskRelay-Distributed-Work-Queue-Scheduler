export type JobStatus =
  | 'scheduled' | 'queued' | 'running' | 'succeeded'
  | 'failed' | 'dead_letter' | 'cancelled';

export interface Job {
  id: string;
  type: string;
  queue: string;
  priority: number;
  status: JobStatus;
  payload: string;
  attempts: number;
  max_attempts: number;
  last_error?: string;
  run_at: string;
  claimed_at?: string;
  claimed_until?: string;
  started_at?: string;
  completed_at?: string;
  worker_id?: string;
  cron_schedule_id?: string;
  created_at: string;
  updated_at: string;
}

export interface JobAttempt {
  id: string;
  job_id: string;
  attempt: number;
  worker_id: string;
  status: 'succeeded' | 'failed';
  error?: string;
  started_at: string;
  ended_at: string;
  duration_ms: number;
}

export interface CronSchedule {
  id: string;
  name: string;
  expression: string;
  job_type: string;
  queue: string;
  priority: number;
  max_attempts: number;
  payload: string;
  enabled: boolean;
  last_fired_at?: string;
  next_fire_at?: string;
  created_at: string;
}

export interface QueueSummary {
  name: string;
  paused: boolean;
  scheduled: number;
  queued: number;
  running: number;
  succeeded_last_24h: number;
  failed_last_24h: number;
  dead_letter: number;
}

export interface Worker {
  id: string;
  hostname: string;
  pid: number;
  started_at: string;
  last_seen_at: string;
  current_job_id?: string;
  jobs_completed: number;
}

export interface DashboardStats {
  total_jobs: number;
  queued: number;
  running: number;
  scheduled: number;
  dead_letter: number;
  succeeded_last_24h: number;
  failed_last_24h: number;
  average_duration_ms: number;
  active_workers: number;
  active_crons: number;
  recent_failures: Job[];
}

export interface ListJobsResp {
  jobs: Job[];
  total: number;
}
