package queue

import (
	"context"
	"database/sql"
	"errors"
	"log"
	"time"

	"github.com/robfig/cron/v3"
	"github.com/taskrelay/backend/internal/config"
	"github.com/taskrelay/backend/internal/models"
)

// Scheduler periodically scans cron_schedules; for every enabled row whose
// next_fire_at has passed, it enqueues a Job and updates next_fire_at.
//
// We deliberately don't keep cron entries in process memory — restarting the
// server should never lose schedules and shouldn't fire double-runs.
type Scheduler struct {
	store *Store
	db    *sql.DB
	cfg   *config.Config
	parser cron.Parser
}

func NewScheduler(store *Store, db *sql.DB, cfg *config.Config) *Scheduler {
	return &Scheduler{
		store:  store,
		db:     db,
		cfg:    cfg,
		// Standard 5-field cron (no seconds). Permissive descriptors like "@daily" are fine.
		parser: cron.NewParser(cron.Minute | cron.Hour | cron.Dom | cron.Month | cron.Dow | cron.Descriptor),
	}
}

func (s *Scheduler) Start(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(s.cfg.SchedulerInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				s.tick()
			}
		}
	}()
	log.Printf("[scheduler] started, polling every %s", s.cfg.SchedulerInterval)
}

func (s *Scheduler) tick() {
	now := time.Now().UTC()
	rows, err := s.db.Query(`
		SELECT id, name, expression, job_type, queue, priority, max_attempts, payload,
		       enabled, last_fired_at, next_fire_at
		FROM cron_schedules WHERE enabled = 1`)
	if err != nil {
		log.Printf("[scheduler] query: %v", err)
		return
	}
	// Collect rows into memory before issuing more queries (single-conn deadlock guard).
	type row struct {
		id, name, expr, jobType, queue, payload string
		priority, maxAttempts                   int
		lastFire, nextFire                      *time.Time
	}
	var list []row
	for rows.Next() {
		var r row
		var enabled int
		var last, next sql.NullTime
		if err := rows.Scan(&r.id, &r.name, &r.expr, &r.jobType, &r.queue, &r.priority,
			&r.maxAttempts, &r.payload, &enabled, &last, &next); err != nil {
			continue
		}
		if last.Valid { t := last.Time; r.lastFire = &t }
		if next.Valid { t := next.Time; r.nextFire = &t }
		list = append(list, r)
	}
	rows.Close()

	for _, r := range list {
		// Compute or refresh next_fire_at if we don't have one.
		next := r.nextFire
		if next == nil {
			sched, err := s.parser.Parse(r.expr)
			if err != nil {
				log.Printf("[scheduler] %q has bad expression %q: %v", r.name, r.expr, err)
				continue
			}
			n := sched.Next(now)
			next = &n
			_, _ = s.db.Exec(`UPDATE cron_schedules SET next_fire_at = ? WHERE id = ?`, n, r.id)
			continue
		}
		if !now.Before(*next) {
			// Fire — enqueue a new job and compute the next tick.
			_, err := s.store.Enqueue(EnqueueOpts{
				Type:           r.jobType,
				Queue:          r.queue,
				Priority:       r.priority,
				Payload:        r.payload,
				MaxAttempts:    r.maxAttempts,
				RunAt:          now,
				CronScheduleID: r.id,
			})
			if err != nil {
				log.Printf("[scheduler] enqueue for %q failed: %v", r.name, err)
				continue
			}
			sched, err := s.parser.Parse(r.expr)
			if err != nil {
				continue
			}
			n := sched.Next(now)
			_, _ = s.db.Exec(`UPDATE cron_schedules SET last_fired_at = ?, next_fire_at = ? WHERE id = ?`,
				now, n, r.id)
		}
	}
}

// Recompute is called by the API layer when a schedule is created or updated,
// so the dashboard shows the right next_fire_at immediately.
func (s *Scheduler) Recompute(id string) error {
	var expr string
	var enabled int
	err := s.db.QueryRow(`SELECT expression, enabled FROM cron_schedules WHERE id = ?`, id).Scan(&expr, &enabled)
	if err != nil {
		return err
	}
	if enabled == 0 {
		_, err = s.db.Exec(`UPDATE cron_schedules SET next_fire_at = NULL WHERE id = ?`, id)
		return err
	}
	sched, err := s.parser.Parse(expr)
	if err != nil {
		return err
	}
	next := sched.Next(time.Now().UTC())
	_, err = s.db.Exec(`UPDATE cron_schedules SET next_fire_at = ? WHERE id = ?`, next, id)
	return err
}

// ParseExpression validates a cron expression — used by the API layer for input
// validation before persisting.
func (s *Scheduler) ParseExpression(expr string) error {
	if _, err := s.parser.Parse(expr); err != nil {
		return errors.New("invalid cron expression: " + err.Error())
	}
	return nil
}

// CronSchedule is exposed for the API.
type cronSchedule = models.CronSchedule
