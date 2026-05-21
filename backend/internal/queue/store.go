package queue

import (
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/taskrelay/backend/internal/backoff"
	"github.com/taskrelay/backend/internal/config"
	"github.com/taskrelay/backend/internal/models"
)

// Store wraps every job/queue/cron mutation. All state transitions happen
// here so concurrency and integrity live in one file. Callers (HTTP handlers,
// worker pool, cron scheduler) only see typed methods.
type Store struct {
	db  *sql.DB
	cfg *config.Config
}

func NewStore(db *sql.DB, cfg *config.Config) *Store {
	return &Store{db: db, cfg: cfg}
}

// ---- Enqueue paths ----

type EnqueueOpts struct {
	Type           string
	Queue          string
	Priority       int    // 1..10
	Payload        string // JSON
	MaxAttempts    int
	RunAt          time.Time // zero ⇒ now
	CronScheduleID string    // empty unless created by the scheduler
}

func (s *Store) Enqueue(o EnqueueOpts) (*models.Job, error) {
	if strings.TrimSpace(o.Type) == "" {
		return nil, errors.New("type required")
	}
	if o.Queue == "" {
		o.Queue = "default"
	}
	if o.Priority < 1 {
		o.Priority = 5
	}
	if o.Priority > 10 {
		o.Priority = 10
	}
	if o.MaxAttempts <= 0 {
		o.MaxAttempts = s.cfg.DefaultMaxAttempts
	}
	if o.Payload == "" {
		o.Payload = "{}"
	}
	now := time.Now().UTC()
	if o.RunAt.IsZero() {
		o.RunAt = now
	}
	status := models.StatusQueued
	if o.RunAt.After(now.Add(1 * time.Second)) {
		status = models.StatusScheduled
	}

	job := &models.Job{
		ID:          uuid.NewString(),
		Type:        o.Type,
		Queue:       o.Queue,
		Priority:    o.Priority,
		Status:      status,
		Payload:     o.Payload,
		MaxAttempts: o.MaxAttempts,
		RunAt:       o.RunAt,
		CreatedAt:   now,
		UpdatedAt:   now,
	}
	if o.CronScheduleID != "" {
		job.CronScheduleID = &o.CronScheduleID
	}

	_, err := s.db.Exec(`
		INSERT INTO jobs (id, type, queue, priority, status, payload, max_attempts, run_at,
		                  cron_schedule_id, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		job.ID, job.Type, job.Queue, job.Priority, string(job.Status), job.Payload,
		job.MaxAttempts, job.RunAt, nullable(job.CronScheduleID), job.CreatedAt, job.UpdatedAt)
	if err != nil {
		return nil, err
	}
	return job, nil
}

// ---- Claim path (called by every worker) ----

// Claim atomically picks the next job a worker should run. Returns nil on no work.
//
// Priority + age ordering: status=queued AND run_at<=now AND queue not paused,
// ordered by priority DESC, then run_at ASC (older first), then created_at ASC.
//
// We use SQLite's UPDATE ... RETURNING (SQLite 3.35+) so the read and the
// claim happen in a single atomic statement — no race between two workers
// picking the same row.
func (s *Store) Claim(workerID string) (*models.Job, error) {
	now := time.Now().UTC()
	until := now.Add(s.cfg.LeaseDuration)
	row := s.db.QueryRow(`
		UPDATE jobs SET
			status = 'running',
			claimed_at = ?,
			claimed_until = ?,
			started_at = COALESCE(started_at, ?),
			worker_id = ?,
			updated_at = ?
		WHERE id = (
			SELECT j.id FROM jobs j
			LEFT JOIN queue_states qs ON qs.name = j.queue
			WHERE j.status IN ('queued','scheduled')
			  AND j.run_at <= ?
			  AND COALESCE(qs.paused, 0) = 0
			ORDER BY j.priority DESC, j.run_at ASC, j.created_at ASC
			LIMIT 1
		)
		RETURNING id, type, queue, priority, status, payload, attempts, max_attempts,
		          last_error, run_at, claimed_at, claimed_until, started_at,
		          completed_at, worker_id, cron_schedule_id, created_at, updated_at`,
		now, until, now, workerID, now, now,
	)
	return scanJobRow(row)
}

// ExtendLease — called periodically by the worker that owns a running job.
// If the worker dies mid-handler, lease lapses and the reaper requeues.
func (s *Store) ExtendLease(jobID, workerID string) error {
	until := time.Now().UTC().Add(s.cfg.LeaseDuration)
	res, err := s.db.Exec(`
		UPDATE jobs SET claimed_until = ?, updated_at = ?
		WHERE id = ? AND worker_id = ? AND status = 'running'`,
		until, time.Now().UTC(), jobID, workerID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("lease lost — job was reclaimed by reaper")
	}
	return nil
}

// ---- Completion paths ----

// Succeed marks the job as succeeded and records the attempt.
func (s *Store) Succeed(jobID, workerID string, startedAt time.Time) error {
	now := time.Now().UTC()
	attempts, _ := s.currentAttempts(jobID)
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`
		UPDATE jobs SET status = 'succeeded', attempts = attempts + 1,
			completed_at = ?, updated_at = ?, last_error = '',
			claimed_at = NULL, claimed_until = NULL
		WHERE id = ?`, now, now, jobID); err != nil {
		return err
	}
	if _, err := tx.Exec(`
		INSERT INTO job_attempts (id, job_id, attempt_num, worker_id, status, started_at, ended_at, duration_ms)
		VALUES (?, ?, ?, ?, 'succeeded', ?, ?, ?)`,
		uuid.NewString(), jobID, attempts+1, workerID, startedAt, now,
		int(now.Sub(startedAt).Milliseconds())); err != nil {
		return err
	}
	if _, err := tx.Exec(`UPDATE workers SET jobs_completed = jobs_completed + 1, current_job_id = NULL WHERE id = ?`,
		workerID); err != nil {
		return err
	}
	return tx.Commit()
}

// Fail records a failed run. If attempts (after this one) is below max, the
// job goes back to queued with backoff. Otherwise it moves to dead_letter.
func (s *Store) Fail(jobID, workerID string, startedAt time.Time, runErr error) error {
	now := time.Now().UTC()
	attempts, maxAttempts := s.currentAttempts(jobID)
	newAttempts := attempts + 1
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`
		INSERT INTO job_attempts (id, job_id, attempt_num, worker_id, status, error, started_at, ended_at, duration_ms)
		VALUES (?, ?, ?, ?, 'failed', ?, ?, ?, ?)`,
		uuid.NewString(), jobID, newAttempts, workerID, runErr.Error(), startedAt, now,
		int(now.Sub(startedAt).Milliseconds())); err != nil {
		return err
	}

	if newAttempts < maxAttempts {
		delay := backoff.Exponential(newAttempts, s.cfg.BackoffBase, s.cfg.BackoffMax)
		runAt := now.Add(delay)
		if _, err := tx.Exec(`
			UPDATE jobs SET status = 'queued', attempts = ?, last_error = ?,
				run_at = ?, claimed_at = NULL, claimed_until = NULL,
				updated_at = ?
			WHERE id = ?`,
			newAttempts, runErr.Error(), runAt, now, jobID); err != nil {
			return err
		}
	} else {
		if _, err := tx.Exec(`
			UPDATE jobs SET status = 'dead_letter', attempts = ?, last_error = ?,
				completed_at = ?, claimed_at = NULL, claimed_until = NULL,
				updated_at = ?
			WHERE id = ?`,
			newAttempts, runErr.Error(), now, now, jobID); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(`UPDATE workers SET current_job_id = NULL WHERE id = ?`, workerID); err != nil {
		return err
	}
	return tx.Commit()
}

// ---- Reaper: reclaim leases that expired (worker died) ----

func (s *Store) ReclaimExpired() (int, error) {
	now := time.Now().UTC()
	res, err := s.db.Exec(`
		UPDATE jobs SET status = 'queued',
			claimed_at = NULL, claimed_until = NULL,
			last_error = 'lease expired — worker did not heartbeat',
			updated_at = ?
		WHERE status = 'running' AND claimed_until IS NOT NULL AND claimed_until < ?`,
		now, now)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return int(n), nil
}

// ---- Operator actions (HTTP handlers) ----

func (s *Store) Cancel(jobID string) error {
	res, err := s.db.Exec(`
		UPDATE jobs SET status = 'cancelled', updated_at = ?
		WHERE id = ? AND status IN ('queued','scheduled')`, time.Now().UTC(), jobID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("job not found or already running/finished")
	}
	return nil
}

// Retry resets a terminal-state job and re-enqueues it immediately.
func (s *Store) Retry(jobID string) error {
	res, err := s.db.Exec(`
		UPDATE jobs SET status = 'queued', attempts = 0, last_error = '',
			run_at = ?, claimed_at = NULL, claimed_until = NULL,
			started_at = NULL, completed_at = NULL,
			worker_id = '', updated_at = ?
		WHERE id = ? AND status IN ('failed','dead_letter','succeeded','cancelled')`,
		time.Now().UTC(), time.Now().UTC(), jobID)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errors.New("only finished jobs can be retried")
	}
	return nil
}

func (s *Store) Delete(jobID string) error {
	_, err := s.db.Exec(`DELETE FROM jobs WHERE id = ?`, jobID)
	return err
}

func (s *Store) DrainQueue(queue string) (int, error) {
	res, err := s.db.Exec(`
		UPDATE jobs SET status = 'cancelled', updated_at = ?
		WHERE queue = ? AND status IN ('queued','scheduled')`, time.Now().UTC(), queue)
	if err != nil {
		return 0, err
	}
	n, _ := res.RowsAffected()
	return int(n), nil
}

func (s *Store) PauseQueue(queue string, paused bool) error {
	var pausedInt int
	var pausedAt any
	if paused {
		pausedInt = 1
		pausedAt = time.Now().UTC()
	} else {
		pausedAt = nil
	}
	_, err := s.db.Exec(`
		INSERT INTO queue_states (name, paused, paused_at) VALUES (?, ?, ?)
		ON CONFLICT(name) DO UPDATE SET paused = excluded.paused, paused_at = excluded.paused_at`,
		queue, pausedInt, pausedAt)
	return err
}

// ---- Reads ----

func (s *Store) GetJob(id string) (*models.Job, error) {
	row := s.db.QueryRow(`
		SELECT id, type, queue, priority, status, payload, attempts, max_attempts,
		       last_error, run_at, claimed_at, claimed_until, started_at,
		       completed_at, worker_id, cron_schedule_id, created_at, updated_at
		FROM jobs WHERE id = ?`, id)
	return scanJobRow(row)
}

type ListJobsFilter struct {
	Status []string
	Queue  string
	Type   string
	Search string
	Limit  int
	Offset int
}

func (s *Store) ListJobs(f ListJobsFilter) ([]models.Job, int, error) {
	if f.Limit <= 0 || f.Limit > 500 {
		f.Limit = 100
	}

	conds := []string{"1=1"}
	args := []any{}
	if len(f.Status) > 0 {
		placeholders := strings.TrimRight(strings.Repeat("?,", len(f.Status)), ",")
		conds = append(conds, "status IN ("+placeholders+")")
		for _, st := range f.Status {
			args = append(args, st)
		}
	}
	if f.Queue != "" {
		conds = append(conds, "queue = ?")
		args = append(args, f.Queue)
	}
	if f.Type != "" {
		conds = append(conds, "type = ?")
		args = append(args, f.Type)
	}
	if f.Search != "" {
		conds = append(conds, "(id LIKE ? OR type LIKE ? OR last_error LIKE ?)")
		needle := "%" + f.Search + "%"
		args = append(args, needle, needle, needle)
	}
	where := strings.Join(conds, " AND ")

	var total int
	countArgs := append([]any{}, args...)
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE `+where, countArgs...).Scan(&total); err != nil {
		return nil, 0, err
	}

	args = append(args, f.Limit, f.Offset)
	rows, err := s.db.Query(`
		SELECT id, type, queue, priority, status, payload, attempts, max_attempts,
		       last_error, run_at, claimed_at, claimed_until, started_at,
		       completed_at, worker_id, cron_schedule_id, created_at, updated_at
		FROM jobs WHERE `+where+`
		ORDER BY
			CASE status WHEN 'running' THEN 0 WHEN 'queued' THEN 1 WHEN 'scheduled' THEN 2
			            WHEN 'dead_letter' THEN 3 WHEN 'failed' THEN 4 ELSE 5 END,
			priority DESC, run_at DESC, created_at DESC
		LIMIT ? OFFSET ?`, args...)
	if err != nil {
		return nil, 0, err
	}
	// Drain rows fully before any further DB call (single-conn deadlock guard).
	out := []models.Job{}
	for rows.Next() {
		j, err := scanJobRowSet(rows)
		if err != nil {
			continue
		}
		out = append(out, *j)
	}
	rows.Close()

	return out, total, nil
}

func (s *Store) ListAttempts(jobID string) ([]models.JobAttempt, error) {
	rows, err := s.db.Query(`
		SELECT id, job_id, attempt_num, worker_id, status, error, started_at, ended_at, duration_ms
		FROM job_attempts WHERE job_id = ? ORDER BY attempt_num DESC`, jobID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []models.JobAttempt{}
	for rows.Next() {
		var a models.JobAttempt
		if err := rows.Scan(&a.ID, &a.JobID, &a.AttemptNum, &a.WorkerID, &a.Status,
			&a.Error, &a.StartedAt, &a.EndedAt, &a.DurationMS); err == nil {
			out = append(out, a)
		}
	}
	return out, nil
}

// ---- Queue summaries ----

func (s *Store) QueueSummaries() ([]models.QueueSummary, error) {
	// Discover queue names (from jobs + paused queues).
	names := map[string]bool{"default": true}
	rows, err := s.db.Query(`SELECT DISTINCT queue FROM jobs`)
	if err == nil {
		for rows.Next() {
			var n string
			if err := rows.Scan(&n); err == nil { names[n] = true }
		}
		rows.Close()
	}
	pausedRows, err := s.db.Query(`SELECT name FROM queue_states WHERE paused = 1`)
	pausedSet := map[string]bool{}
	if err == nil {
		for pausedRows.Next() {
			var n string
			if err := pausedRows.Scan(&n); err == nil {
				names[n] = true
				pausedSet[n] = true
			}
		}
		pausedRows.Close()
	}

	out := []models.QueueSummary{}
	day := time.Now().UTC().Add(-24 * time.Hour)
	for name := range names {
		summary := models.QueueSummary{Name: name, Paused: pausedSet[name]}
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND status='scheduled'`, name).Scan(&summary.Scheduled)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND status='queued'`, name).Scan(&summary.Queued)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND status='running'`, name).Scan(&summary.Running)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND status='dead_letter'`, name).Scan(&summary.DeadLetter)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND status='succeeded' AND completed_at >= ?`, name, day).Scan(&summary.SucceededLast24h)
		_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE queue=? AND (status='failed' OR status='dead_letter') AND completed_at >= ?`, name, day).Scan(&summary.FailedLast24h)
		out = append(out, summary)
	}
	return out, nil
}

// ---- helpers ----

func (s *Store) currentAttempts(jobID string) (int, int) {
	var attempts, max int
	_ = s.db.QueryRow(`SELECT attempts, max_attempts FROM jobs WHERE id = ?`, jobID).Scan(&attempts, &max)
	return attempts, max
}

func nullable(p *string) any {
	if p == nil || *p == "" {
		return nil
	}
	return *p
}

// scanJobRow / scanJobRowSet share the same scan logic for *sql.Row and *sql.Rows.
type rowScanner interface{ Scan(dest ...any) error }

func scanJobRow(r rowScanner) (*models.Job, error) {
	j, err := scanJobRowSet(r)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, nil
	}
	return j, err
}

func scanJobRowSet(r rowScanner) (*models.Job, error) {
	var j models.Job
	var status string
	var lastErr string
	var claimedAt, claimedUntil, startedAt, completedAt sql.NullTime
	var cronID sql.NullString
	err := r.Scan(&j.ID, &j.Type, &j.Queue, &j.Priority, &status, &j.Payload,
		&j.Attempts, &j.MaxAttempts, &lastErr, &j.RunAt,
		&claimedAt, &claimedUntil, &startedAt, &completedAt, &j.WorkerID, &cronID,
		&j.CreatedAt, &j.UpdatedAt)
	if err != nil {
		return nil, err
	}
	j.Status = models.JobStatus(status)
	j.LastError = lastErr
	if claimedAt.Valid    { t := claimedAt.Time;    j.ClaimedAt    = &t }
	if claimedUntil.Valid { t := claimedUntil.Time; j.ClaimedUntil = &t }
	if startedAt.Valid    { t := startedAt.Time;    j.StartedAt    = &t }
	if completedAt.Valid  { t := completedAt.Time;  j.CompletedAt  = &t }
	if cronID.Valid       { v := cronID.String;     j.CronScheduleID = &v }
	return &j, nil
}

// Sprintf is used by debug helpers in worker/reaper.
var _ = fmt.Sprintf
