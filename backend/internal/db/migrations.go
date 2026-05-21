package db

import "database/sql"

var schema = []string{
	`CREATE TABLE IF NOT EXISTS jobs (
		id               TEXT PRIMARY KEY,
		type             TEXT NOT NULL,
		queue            TEXT NOT NULL DEFAULT 'default',
		priority         INTEGER NOT NULL DEFAULT 5,
		status           TEXT NOT NULL DEFAULT 'queued',
		payload          TEXT NOT NULL DEFAULT '{}',
		attempts         INTEGER NOT NULL DEFAULT 0,
		max_attempts     INTEGER NOT NULL DEFAULT 5,
		last_error       TEXT NOT NULL DEFAULT '',
		run_at           DATETIME NOT NULL,
		claimed_at       DATETIME,
		claimed_until    DATETIME,
		started_at       DATETIME,
		completed_at     DATETIME,
		worker_id        TEXT NOT NULL DEFAULT '',
		cron_schedule_id TEXT,
		created_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		updated_at       DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);`,
	// Critical index for the worker claim query (status + run_at + priority).
	`CREATE INDEX IF NOT EXISTS idx_jobs_claim ON jobs(status, run_at, priority DESC, created_at);`,
	`CREATE INDEX IF NOT EXISTS idx_jobs_queue_status ON jobs(queue, status, run_at);`,
	`CREATE INDEX IF NOT EXISTS idx_jobs_status_completed ON jobs(status, completed_at);`,
	`CREATE INDEX IF NOT EXISTS idx_jobs_lease ON jobs(status, claimed_until);`,

	`CREATE TABLE IF NOT EXISTS job_attempts (
		id          TEXT PRIMARY KEY,
		job_id      TEXT NOT NULL,
		attempt_num INTEGER NOT NULL,
		worker_id   TEXT NOT NULL DEFAULT '',
		status      TEXT NOT NULL,
		error       TEXT NOT NULL DEFAULT '',
		started_at  DATETIME NOT NULL,
		ended_at    DATETIME NOT NULL,
		duration_ms INTEGER NOT NULL DEFAULT 0,
		FOREIGN KEY (job_id) REFERENCES jobs(id) ON DELETE CASCADE
	);`,
	`CREATE INDEX IF NOT EXISTS idx_attempts_job ON job_attempts(job_id, attempt_num);`,

	`CREATE TABLE IF NOT EXISTS cron_schedules (
		id            TEXT PRIMARY KEY,
		name          TEXT NOT NULL,
		expression    TEXT NOT NULL,
		job_type      TEXT NOT NULL,
		queue         TEXT NOT NULL DEFAULT 'default',
		priority      INTEGER NOT NULL DEFAULT 5,
		max_attempts  INTEGER NOT NULL DEFAULT 5,
		payload       TEXT NOT NULL DEFAULT '{}',
		enabled       INTEGER NOT NULL DEFAULT 1,
		last_fired_at DATETIME,
		next_fire_at  DATETIME,
		created_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
	);`,

	`CREATE TABLE IF NOT EXISTS queue_states (
		name      TEXT PRIMARY KEY,
		paused    INTEGER NOT NULL DEFAULT 0,
		paused_at DATETIME
	);`,

	`CREATE TABLE IF NOT EXISTS workers (
		id              TEXT PRIMARY KEY,
		hostname        TEXT NOT NULL DEFAULT '',
		pid             INTEGER NOT NULL DEFAULT 0,
		started_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		last_seen_at    DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
		current_job_id  TEXT,
		jobs_completed  INTEGER NOT NULL DEFAULT 0
	);`,
}

func Migrate(db *sql.DB) error {
	for _, stmt := range schema {
		if _, err := db.Exec(stmt); err != nil {
			return err
		}
	}
	return nil
}
