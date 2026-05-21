package api

import (
	"database/sql"
	"net/http"
	"time"

	"github.com/gin-contrib/cors"
	"github.com/gin-gonic/gin"
	"github.com/taskrelay/backend/internal/config"
	"github.com/taskrelay/backend/internal/queue"
)

type Server struct {
	cfg   *config.Config
	db    *sql.DB
	store *queue.Store
	sched *queue.Scheduler
}

func NewServer(cfg *config.Config, db *sql.DB, store *queue.Store, sched *queue.Scheduler) *Server {
	return &Server{cfg: cfg, db: db, store: store, sched: sched}
}

func (s *Server) Router() *gin.Engine {
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery())
	r.Use(gin.LoggerWithConfig(gin.LoggerConfig{SkipPaths: []string{"/healthz"}}))

	r.Use(cors.New(cors.Config{
		AllowOrigins:     s.cfg.AllowedOrigins,
		AllowMethods:     []string{"GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"},
		AllowHeaders:     []string{"Origin", "Content-Type", "Authorization"},
		ExposeHeaders:    []string{"Content-Length"},
		AllowCredentials: true,
		MaxAge:           12 * time.Hour,
	}))

	r.GET("/healthz", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"status": "ok", "time": time.Now().UTC()})
	})

	// All /api/* protected by the shared admin token.
	api := r.Group("/api")
	api.Use(TokenAuth(s.cfg.AdminToken))

	api.GET("/dashboard", s.handleDashboard)

	api.GET("/jobs", s.handleListJobs)
	api.GET("/jobs/:id", s.handleGetJob)
	api.POST("/jobs", s.handleEnqueueJob)
	api.POST("/jobs/:id/cancel", s.handleCancelJob)
	api.POST("/jobs/:id/retry", s.handleRetryJob)
	api.DELETE("/jobs/:id", s.handleDeleteJob)

	api.GET("/queues", s.handleListQueues)
	api.POST("/queues/:name/pause", s.handlePauseQueue)
	api.POST("/queues/:name/resume", s.handleResumeQueue)
	api.POST("/queues/:name/drain", s.handleDrainQueue)

	api.GET("/crons", s.handleListCrons)
	api.POST("/crons", s.handleCreateCron)
	api.PATCH("/crons/:id", s.handleUpdateCron)
	api.DELETE("/crons/:id", s.handleDeleteCron)

	api.GET("/workers", s.handleListWorkers)

	api.GET("/dlq", s.handleListDLQ)
	api.POST("/dlq/:id/requeue", s.handleRequeueDLQ)
	api.POST("/dlq/requeue-all", s.handleRequeueAllDLQ)

	return r
}
