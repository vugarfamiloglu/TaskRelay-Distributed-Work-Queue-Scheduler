package api

import (
	"net/http"

	"github.com/gin-gonic/gin"
)

func (s *Server) handleListQueues(c *gin.Context) {
	out, err := s.store.QueueSummaries()
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, out)
}

func (s *Server) handlePauseQueue(c *gin.Context) {
	if err := s.store.PauseQueue(c.Param("name"), true); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "paused"})
}

func (s *Server) handleResumeQueue(c *gin.Context) {
	if err := s.store.PauseQueue(c.Param("name"), false); err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"status": "resumed"})
}

func (s *Server) handleDrainQueue(c *gin.Context) {
	n, err := s.store.DrainQueue(c.Param("name"))
	if err != nil {
		c.JSON(http.StatusInternalServerError, gin.H{"error": err.Error()})
		return
	}
	c.JSON(http.StatusOK, gin.H{"cancelled": n})
}
