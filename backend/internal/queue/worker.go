package queue

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"log"
	"os"
	"runtime/debug"
	"sync"
	"time"

	"github.com/google/uuid"
	"github.com/taskrelay/backend/internal/config"
	"github.com/taskrelay/backend/internal/models"
)

// Handler is what user code registers per job type.
// Return nil on success; return an error to retry / send to dead-letter.
type Handler func(ctx context.Context, job *models.Job) error

// Pool owns N concurrent workers, each polling the store for the next job.
//
// Concurrency model:
//   - N goroutines, each in a poll loop with backoff when idle.
//   - Each running job spawns a heartbeat goroutine that extends the lease.
//   - On graceful shutdown (ctx cancel), each worker finishes its current job
//     (or its lease lapses and the reaper requeues).
type Pool struct {
	store    *Store
	db       *sql.DB
	cfg      *config.Config
	handlers map[string]Handler

	mu       sync.RWMutex
	workerID string
	wg       sync.WaitGroup
}

func NewPool(store *Store, db *sql.DB, cfg *config.Config) *Pool {
	return &Pool{
		store:    store,
		db:       db,
		cfg:      cfg,
		handlers: map[string]Handler{},
	}
}

// Register binds a Handler to a job type. Call before Start.
func (p *Pool) Register(jobType string, h Handler) {
	p.mu.Lock()
	defer p.mu.Unlock()
	p.handlers[jobType] = h
}

func (p *Pool) handlerFor(jobType string) (Handler, bool) {
	p.mu.RLock()
	defer p.mu.RUnlock()
	h, ok := p.handlers[jobType]
	return h, ok
}

// Start spawns p.cfg.WorkerCount goroutines. Returns immediately. Use the
// context to stop the pool; Wait blocks until all workers have drained.
func (p *Pool) Start(ctx context.Context) {
	pid := os.Getpid()
	host, _ := os.Hostname()
	for i := 0; i < p.cfg.WorkerCount; i++ {
		workerID := fmt.Sprintf("w-%s-%d-%d", uuid.NewString()[:8], pid, i)
		p.registerWorker(workerID, host, pid)
		p.wg.Add(1)
		go p.workerLoop(ctx, workerID)
	}
	log.Printf("[pool] started %d workers on host=%s pid=%d", p.cfg.WorkerCount, host, pid)
}

func (p *Pool) Wait() { p.wg.Wait() }

func (p *Pool) workerLoop(ctx context.Context, workerID string) {
	defer p.wg.Done()
	defer p.unregisterWorker(workerID)

	// Backoff when no work is available so we don't hammer SQLite.
	idleSleep := 250 * time.Millisecond
	maxIdle   := 2 * time.Second

	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		job, err := p.store.Claim(workerID)
		if err != nil {
			log.Printf("[worker %s] claim error: %v", workerID, err)
			time.Sleep(maxIdle)
			continue
		}
		if job == nil {
			// Nothing to do — small sleep, longer next time up to maxIdle.
			select {
			case <-ctx.Done():
				return
			case <-time.After(idleSleep):
			}
			if idleSleep < maxIdle {
				idleSleep *= 2
			}
			continue
		}
		idleSleep = 250 * time.Millisecond // reset when we got work

		p.runJob(ctx, workerID, job)
	}
}

func (p *Pool) runJob(ctx context.Context, workerID string, job *models.Job) {
	// Mark which job this worker is on (for the dashboard).
	_, _ = p.db.Exec(`UPDATE workers SET current_job_id = ?, last_seen_at = ? WHERE id = ?`,
		job.ID, time.Now().UTC(), workerID)

	startedAt := time.Now().UTC()
	handler, ok := p.handlerFor(job.Type)
	if !ok {
		err := fmt.Errorf("no handler registered for job type %q", job.Type)
		_ = p.store.Fail(job.ID, workerID, startedAt, err)
		return
	}

	// Heartbeat goroutine: extend the lease until the job finishes.
	heartbeatCtx, cancelHeartbeat := context.WithCancel(ctx)
	defer cancelHeartbeat()
	go func() {
		t := time.NewTicker(p.cfg.LeaseHeartbeat)
		defer t.Stop()
		for {
			select {
			case <-heartbeatCtx.Done():
				return
			case <-t.C:
				if err := p.store.ExtendLease(job.ID, workerID); err != nil {
					log.Printf("[worker %s] lease lost for %s: %v", workerID, job.ID, err)
					return
				}
			}
		}
	}()

	// Run the handler under a timeout slightly shorter than the lease so it
	// doesn't get reclaimed mid-flight.
	handlerCtx, cancelHandler := context.WithTimeout(ctx, p.cfg.LeaseDuration-5*time.Second)
	defer cancelHandler()

	runErr := safeRun(handlerCtx, handler, job)
	cancelHeartbeat()

	if runErr != nil {
		log.Printf("[worker %s] job %s (%s) failed: %v", workerID, job.ID, job.Type, runErr)
		_ = p.store.Fail(job.ID, workerID, startedAt, runErr)
		return
	}
	if err := p.store.Succeed(job.ID, workerID, startedAt); err != nil {
		log.Printf("[worker %s] succeed write failed for %s: %v", workerID, job.ID, err)
	}
}

// safeRun isolates the user handler — a panic becomes a normal error so the
// worker keeps running.
func safeRun(ctx context.Context, h Handler, job *models.Job) (err error) {
	defer func() {
		if r := recover(); r != nil {
			err = fmt.Errorf("handler panic: %v\n%s", r, string(debug.Stack()))
		}
	}()
	return h(ctx, job)
}

// ---- worker registration in DB (for the dashboard's "Workers" tab) ----

func (p *Pool) registerWorker(workerID, host string, pid int) {
	_, _ = p.db.Exec(`
		INSERT INTO workers (id, hostname, pid, started_at, last_seen_at)
		VALUES (?, ?, ?, ?, ?)`,
		workerID, host, pid, time.Now().UTC(), time.Now().UTC())
}

func (p *Pool) unregisterWorker(workerID string) {
	_, _ = p.db.Exec(`DELETE FROM workers WHERE id = ?`, workerID)
}

// ---- helpers exposed for callers ----

// Lock to keep `errors` import alive in older versions of Go that strip it.
var _ = errors.New
