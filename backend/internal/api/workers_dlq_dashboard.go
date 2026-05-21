package api

import (
	"database/sql"
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/taskrelay/backend/internal/models"
	"github.com/taskrelay/backend/internal/queue"
)

// --- workers ---

func (s *Server) handleListWorkers(c *gin.Context) {
	rows, err := s.db.Query(`
		SELECT w.id, w.hostname, w.pid, w.started_at, w.last_seen_at, w.current_job_id, w.jobs_completed
		FROM workers w ORDER BY w.started_at DESC`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	out := []models.Worker{}
	for rows.Next() {
		var w models.Worker
		var cur sql.NullString
		if err := rows.Scan(&w.ID, &w.Hostname, &w.PID, &w.StartedAt, &w.LastSeenAt, &cur, &w.JobsCompleted); err == nil {
			if cur.Valid { v := cur.String; w.CurrentJobID = &v }
			out = append(out, w)
		}
	}
	c.JSON(http.StatusOK, out)
}

// --- dead letter ---

func (s *Server) handleListDLQ(c *gin.Context) {
	f := queue.ListJobsFilter{
		Status: []string{string(models.StatusDeadLetter)},
		Queue:  c.Query("queue"),
		Type:   c.Query("type"),
		Search: c.Query("q"),
		Limit:  parseInt(c.Query("limit"), 100),
		Offset: parseInt(c.Query("offset"), 0),
	}
	jobs, total, err := s.store.ListJobs(f)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"jobs": jobs, "total": total})
}

func (s *Server) handleRequeueDLQ(c *gin.Context) {
	if err := s.store.Retry(c.Param("id")); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "requeued"})
}

func (s *Server) handleRequeueAllDLQ(c *gin.Context) {
	queueName := c.Query("queue")
	q := `SELECT id FROM jobs WHERE status = 'dead_letter'`
	args := []any{}
	if queueName != "" {
		q += ` AND queue = ?`
		args = append(args, queueName)
	}
	rows, err := s.db.Query(q, args...)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	var ids []string
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err == nil {
			ids = append(ids, id)
		}
	}
	rows.Close()

	requeued := 0
	for _, id := range ids {
		if err := s.store.Retry(id); err == nil {
			requeued++
		}
	}
	c.JSON(http.StatusOK, gin.H{"requeued": requeued})
}

// --- dashboard / stats ---

type dashboardStats struct {
	TotalJobs         int     `json:"total_jobs"`
	Queued            int     `json:"queued"`
	Running           int     `json:"running"`
	Scheduled         int     `json:"scheduled"`
	DeadLetter        int     `json:"dead_letter"`
	SucceededLast24h  int     `json:"succeeded_last_24h"`
	FailedLast24h     int     `json:"failed_last_24h"`
	AverageDurationMS float64 `json:"average_duration_ms"`
	ActiveWorkers     int     `json:"active_workers"`
	ActiveCrons       int     `json:"active_crons"`
	RecentFailures    []models.Job `json:"recent_failures"`
}

func (s *Server) handleDashboard(c *gin.Context) {
	st := dashboardStats{}
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs`).Scan(&st.TotalJobs)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status='queued'`).Scan(&st.Queued)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status='running'`).Scan(&st.Running)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status='scheduled'`).Scan(&st.Scheduled)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status='dead_letter'`).Scan(&st.DeadLetter)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM workers`).Scan(&st.ActiveWorkers)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM cron_schedules WHERE enabled = 1`).Scan(&st.ActiveCrons)

	day := time.Now().UTC().Add(-24 * time.Hour)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE status='succeeded' AND completed_at >= ?`, day).Scan(&st.SucceededLast24h)
	_ = s.db.QueryRow(`SELECT COUNT(*) FROM jobs WHERE (status='failed' OR status='dead_letter') AND completed_at >= ?`, day).Scan(&st.FailedLast24h)

	var avgMS sql.NullFloat64
	_ = s.db.QueryRow(`
		SELECT AVG(duration_ms) FROM job_attempts
		WHERE status = 'succeeded' AND ended_at >= ?`, day).Scan(&avgMS)
	if avgMS.Valid {
		st.AverageDurationMS = avgMS.Float64
	}

	// Recent failures — top 5 by completed_at.
	jobs, _, err := s.store.ListJobs(queue.ListJobsFilter{
		Status: []string{"dead_letter", "failed"},
		Limit:  5,
	})
	if err == nil {
		st.RecentFailures = jobs
	}

	c.JSON(http.StatusOK, st)
}

// helper for the worker page to detect "stale" workers in UI (used by Topbar status).
func anyContains(needle string, hay []string) bool {
	for _, h := range hay {
		if strings.Contains(h, needle) { return true }
	}
	return false
}

// Compile-time used to keep _anyContains_ in the package even if no caller in
// this build needs it.
var _ = anyContains
