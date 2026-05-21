package api

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/taskrelay/backend/internal/models"
)

type cronReq struct {
	Name        string `json:"name" binding:"required"`
	Expression  string `json:"expression" binding:"required"`
	JobType     string `json:"job_type" binding:"required"`
	Queue       string `json:"queue"`
	Priority    int    `json:"priority"`
	MaxAttempts int    `json:"max_attempts"`
	Payload     string `json:"payload"`
	Enabled     *bool  `json:"enabled,omitempty"`
}

func (s *Server) handleListCrons(c *gin.Context) {
	rows, err := s.db.Query(`
		SELECT id, name, expression, job_type, queue, priority, max_attempts,
		       payload, enabled, last_fired_at, next_fire_at, created_at
		FROM cron_schedules ORDER BY created_at DESC`)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	defer rows.Close()
	out := []models.CronSchedule{}
	for rows.Next() {
		var c models.CronSchedule
		var enabled int
		var last, next sql.NullTime
		if err := rows.Scan(&c.ID, &c.Name, &c.Expression, &c.JobType, &c.Queue,
			&c.Priority, &c.MaxAttempts, &c.Payload, &enabled,
			&last, &next, &c.CreatedAt); err == nil {
			c.Enabled = enabled == 1
			if last.Valid { t := last.Time; c.LastFiredAt = &t }
			if next.Valid { t := next.Time; c.NextFireAt = &t }
			out = append(out, c)
		}
	}
	c.JSON(http.StatusOK, out)
}

func (s *Server) handleCreateCron(c *gin.Context) {
	var req cronReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if err := s.sched.ParseExpression(req.Expression); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.Queue == "" { req.Queue = "default" }
	if req.Priority == 0 { req.Priority = 5 }
	if req.MaxAttempts == 0 { req.MaxAttempts = 5 }
	if req.Payload == "" { req.Payload = "{}" }
	enabled := 1
	if req.Enabled != nil && !*req.Enabled {
		enabled = 0
	}
	id := uuid.NewString()
	_, err := s.db.Exec(`
		INSERT INTO cron_schedules (id, name, expression, job_type, queue, priority,
		    max_attempts, payload, enabled, created_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		id, req.Name, req.Expression, req.JobType, req.Queue, req.Priority,
		req.MaxAttempts, req.Payload, enabled, time.Now().UTC())
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	_ = s.sched.Recompute(id)
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) handleUpdateCron(c *gin.Context) {
	id := c.Param("id")
	var req cronReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	if req.Expression != "" {
		if err := s.sched.ParseExpression(req.Expression); err != nil {
			c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
			return
		}
	}
	enabled := 1
	if req.Enabled != nil && !*req.Enabled {
		enabled = 0
	}
	if req.Queue == "" { req.Queue = "default" }
	if req.Priority == 0 { req.Priority = 5 }
	if req.MaxAttempts == 0 { req.MaxAttempts = 5 }
	if req.Payload == "" { req.Payload = "{}" }

	res, err := s.db.Exec(`
		UPDATE cron_schedules SET name=?, expression=?, job_type=?, queue=?, priority=?,
		    max_attempts=?, payload=?, enabled=? WHERE id = ?`,
		req.Name, req.Expression, req.JobType, req.Queue, req.Priority,
		req.MaxAttempts, req.Payload, enabled, id)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "cron not found"})
		return
	}
	_ = s.sched.Recompute(id)
	c.JSON(http.StatusOK, gin.H{"status": "updated"})
}

func (s *Server) handleDeleteCron(c *gin.Context) {
	res, err := s.db.Exec(`DELETE FROM cron_schedules WHERE id = ?`, c.Param("id"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	if n, _ := res.RowsAffected(); n == 0 {
		c.JSON(http.StatusNotFound, gin.H{"error": "cron not found"})
		return
	}
	c.Status(http.StatusNoContent)
}
