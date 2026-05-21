package models

import "time"

// JobStatus tracks where a job is in its lifecycle.
//
//   scheduled    — RunAt is in the future
//   queued       — RunAt has passed, waiting for a worker to claim
//   running      — claimed by a worker; lease is being heartbeated
//   succeeded    — handler returned nil
//   failed       — handler returned an error AND attempts >= max_attempts (also moves to dead_letter)
//   dead_letter  — terminal failure; inspectable + requeueable
//   cancelled    — user cancelled before it ran
type JobStatus string

const (
	StatusScheduled  JobStatus = "scheduled"
	StatusQueued     JobStatus = "queued"
	StatusRunning    JobStatus = "running"
	StatusSucceeded  JobStatus = "succeeded"
	StatusFailed     JobStatus = "failed"
	StatusDeadLetter JobStatus = "dead_letter"
	StatusCancelled  JobStatus = "cancelled"
)

type Job struct {
	ID           string     `json:"id"`
	Type         string     `json:"type"`
	Queue        string     `json:"queue"`
	Priority     int        `json:"priority"`     // 1..10; higher = sooner
	Status       JobStatus  `json:"status"`
	Payload      string     `json:"payload"`      // JSON blob — handler decides shape
	Attempts     int        `json:"attempts"`
	MaxAttempts  int        `json:"max_attempts"`
	LastError    string     `json:"last_error,omitempty"`

	RunAt        time.Time  `json:"run_at"`
	ClaimedAt    *time.Time `json:"claimed_at,omitempty"`
	ClaimedUntil *time.Time `json:"claimed_until,omitempty"`  // lease expiry
	StartedAt    *time.Time `json:"started_at,omitempty"`
	CompletedAt  *time.Time `json:"completed_at,omitempty"`
	WorkerID     string     `json:"worker_id,omitempty"`

	CronScheduleID *string `json:"cron_schedule_id,omitempty"`

	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// JobAttempt is one historical run — kept so the user can inspect why earlier
// retries failed. Newest first when listed.
type JobAttempt struct {
	ID         string    `json:"id"`
	JobID      string    `json:"job_id"`
	AttemptNum int       `json:"attempt"`
	WorkerID   string    `json:"worker_id"`
	Status     JobStatus `json:"status"` // succeeded / failed
	Error      string    `json:"error,omitempty"`
	StartedAt  time.Time `json:"started_at"`
	EndedAt    time.Time `json:"ended_at"`
	DurationMS int       `json:"duration_ms"`
}

// CronSchedule fires jobs into a queue on a cron expression.
type CronSchedule struct {
	ID          string     `json:"id"`
	Name        string     `json:"name"`
	Expression  string     `json:"expression"`    // standard 5-field cron
	JobType     string     `json:"job_type"`
	Queue       string     `json:"queue"`
	Priority    int        `json:"priority"`
	MaxAttempts int        `json:"max_attempts"`
	Payload     string     `json:"payload"`
	Enabled     bool       `json:"enabled"`
	LastFiredAt *time.Time `json:"last_fired_at,omitempty"`
	NextFireAt  *time.Time `json:"next_fire_at,omitempty"`
	CreatedAt   time.Time  `json:"created_at"`
}

// Queue is informational — counts of jobs by status. Computed; not a stored row.
type QueueSummary struct {
	Name           string `json:"name"`
	Paused         bool   `json:"paused"`
	Scheduled      int    `json:"scheduled"`
	Queued         int    `json:"queued"`
	Running        int    `json:"running"`
	SucceededLast24h int  `json:"succeeded_last_24h"`
	FailedLast24h    int  `json:"failed_last_24h"`
	DeadLetter     int    `json:"dead_letter"`
}

// QueueState — single row that tracks pause status.
type QueueState struct {
	Name     string    `json:"name"`
	Paused   bool      `json:"paused"`
	PausedAt *time.Time `json:"paused_at,omitempty"`
}

// Worker is a registered process that's pulling jobs.
type Worker struct {
	ID            string     `json:"id"`
	Hostname      string     `json:"hostname"`
	PID           int        `json:"pid"`
	StartedAt     time.Time  `json:"started_at"`
	LastSeenAt    time.Time  `json:"last_seen_at"`
	CurrentJobID  *string    `json:"current_job_id,omitempty"`
	JobsCompleted int        `json:"jobs_completed"`
}
