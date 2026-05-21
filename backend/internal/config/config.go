package config

import (
	"log"
	"os"
	"strconv"
	"strings"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	Port         string
	DatabasePath string
	AdminToken   string

	WorkerCount        int
	LeaseDuration      time.Duration
	LeaseHeartbeat     time.Duration
	ReaperInterval     time.Duration
	SchedulerInterval  time.Duration

	DefaultMaxAttempts int
	BackoffBase        time.Duration
	BackoffMax         time.Duration

	AllowedOrigins []string
}

func Load() *Config {
	_ = godotenv.Load()
	c := &Config{
		Port:              env("PORT", "7700"),
		DatabasePath:      env("DATABASE_PATH", "./taskrelay.db"),
		AdminToken:        env("ADMIN_TOKEN", ""),
		WorkerCount:       envInt("WORKER_COUNT", 8),
		LeaseDuration:     time.Duration(envInt("LEASE_DURATION_SECONDS", 60)) * time.Second,
		LeaseHeartbeat:    time.Duration(envInt("LEASE_HEARTBEAT_SECONDS", 15)) * time.Second,
		ReaperInterval:    time.Duration(envInt("REAPER_INTERVAL_SECONDS", 10)) * time.Second,
		SchedulerInterval: time.Duration(envInt("SCHEDULER_INTERVAL_SECONDS", 2)) * time.Second,
		DefaultMaxAttempts: envInt("DEFAULT_MAX_ATTEMPTS", 5),
		BackoffBase:        time.Duration(envInt("BACKOFF_BASE_SECONDS", 4)) * time.Second,
		BackoffMax:         time.Duration(envInt("BACKOFF_MAX_SECONDS", 3600)) * time.Second,
		AllowedOrigins:     csv(env("ALLOWED_ORIGINS", "http://localhost:3000")),
	}
	if c.AdminToken == "" {
		log.Fatal("[config] ADMIN_TOKEN must be set — refusing to start an unauthenticated control plane")
	}
	if len(c.AdminToken) < 16 {
		log.Println("[config] ADMIN_TOKEN is short — use at least 32 random bytes in production")
	}
	return c
}

func env(k, def string) string {
	if v := os.Getenv(k); v != "" {
		return v
	}
	return def
}
func envInt(k string, def int) int {
	if v := os.Getenv(k); v != "" {
		if n, err := strconv.Atoi(v); err == nil {
			return n
		}
	}
	return def
}
func csv(s string) []string {
	out := []string{}
	for _, p := range strings.Split(s, ",") {
		if p = strings.TrimSpace(p); p != "" {
			out = append(out, p)
		}
	}
	return out
}
