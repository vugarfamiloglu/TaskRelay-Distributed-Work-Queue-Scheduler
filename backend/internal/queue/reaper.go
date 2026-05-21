package queue

import (
	"context"
	"log"
	"time"

	"github.com/taskrelay/backend/internal/config"
)

// Reaper periodically scans for "running" jobs whose lease has expired and
// flips them back to "queued" so another worker can pick them up.
//
// This is the safety net for crashes — a worker that segfaults or whose host
// dies leaves its job stuck. The reaper unsticks it within ReaperInterval.
type Reaper struct {
	store *Store
	cfg   *config.Config
}

func NewReaper(store *Store, cfg *config.Config) *Reaper {
	return &Reaper{store: store, cfg: cfg}
}

func (r *Reaper) Start(ctx context.Context) {
	go func() {
		ticker := time.NewTicker(r.cfg.ReaperInterval)
		defer ticker.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-ticker.C:
				if n, err := r.store.ReclaimExpired(); err != nil {
					log.Printf("[reaper] error: %v", err)
				} else if n > 0 {
					log.Printf("[reaper] reclaimed %d stale jobs", n)
				}
			}
		}
	}()
	log.Printf("[reaper] started, scanning every %s", r.cfg.ReaperInterval)
}
