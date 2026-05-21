package api

import (
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/taskrelay/backend/internal/queue"
)

type enqueueReq struct {
	Type        string          `json:"type" binding:"required"`
	Queue       string          `json:"queue"`
	Priority    int             `json:"priority"`
	Payload     json.RawMessage `json:"payload"`
	MaxAttempts int             `json:"max_attempts"`
	RunAt       *time.Time      `json:"run_at,omitempty"`
}

func (s *Server) handleListJobs(c *gin.Context) {
	f := queue.ListJobsFilter{
		Queue:  c.Query("queue"),
		Type:   c.Query("type"),
		Search: c.Query("q"),
		Limit:  parseInt(c.Query("limit"), 100),
		Offset: parseInt(c.Query("offset"), 0),
	}
	if st := c.Query("status"); st != "" {
		for _, s := range strings.Split(st, ",") {
			s = strings.TrimSpace(s)
			if s != "" {
				f.Status = append(f.Status, s)
			}
		}
	}
	jobs, total, err := s.store.ListJobs(f)
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"jobs": jobs, "total": total})
}

func (s *Server) handleGetJob(c *gin.Context) {
	job, err := s.store.GetJob(c.Param("id"))
	if err != nil || job == nil {
		c.JSON(http.StatusNotFound, gin.H{"error": "job not found"})
		return
	}
	attempts, _ := s.store.ListAttempts(job.ID)
	c.JSON(http.StatusOK, gin.H{"job": job, "attempts": attempts})
}

func (s *Server) handleEnqueueJob(c *gin.Context) {
	var req enqueueReq
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	payload := "{}"
	if len(req.Payload) > 0 {
		payload = string(req.Payload)
	}
	opts := queue.EnqueueOpts{
		Type:        req.Type,
		Queue:       req.Queue,
		Priority:    req.Priority,
		Payload:     payload,
		MaxAttempts: req.MaxAttempts,
	}
	if req.RunAt != nil {
		opts.RunAt = req.RunAt.UTC()
	}
	job, err := s.store.Enqueue(opts)
	if err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusCreated, job)
}

func (s *Server) handleCancelJob(c *gin.Context) {
	if err := s.store.Cancel(c.Param("id")); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "cancelled"})
}

func (s *Server) handleRetryJob(c *gin.Context) {
	if err := s.store.Retry(c.Param("id")); err != nil {
		c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "requeued"})
}

func (s *Server) handleDeleteJob(c *gin.Context) {
	if err := s.store.Delete(c.Param("id")); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.Status(http.StatusNoContent)
}

// helpers

func parseInt(s string, def int) int {
	if s == "" {
		return def
	}
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 {
		return def
	}
	return n
}
