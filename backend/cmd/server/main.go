package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/taskrelay/backend/internal/api"
	"github.com/taskrelay/backend/internal/config"
	"github.com/taskrelay/backend/internal/db"
	"github.com/taskrelay/backend/internal/queue"
)

func main() {
	cfg := config.Load()

	database, err := db.Open(cfg.DatabasePath)
	if err != nil {
		log.Fatalf("open db: %v", err)
	}
	defer database.Close()

	store := queue.NewStore(database, cfg)

	// Start the worker pool, scheduler, and reaper under a shared cancellable
	// context. SIGINT cancels them all; main waits for workers to drain.
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	pool := queue.NewPool(store, database, cfg)
	queue.RegisterBuiltins(pool)
	pool.Start(ctx)

	scheduler := queue.NewScheduler(store, database, cfg)
	scheduler.Start(ctx)

	reaper := queue.NewReaper(store, cfg)
	reaper.Start(ctx)

	server := api.NewServer(cfg, database, store, scheduler)
	httpServer := &http.Server{
		Addr:              ":" + cfg.Port,
		Handler:           server.Router(),
		ReadHeaderTimeout: 10 * time.Second,
		ReadTimeout:       30 * time.Second,
		WriteTimeout:      30 * time.Second,
	}

	go func() {
		log.Printf("[server] TaskRelay listening on :%s", cfg.Port)
		if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("http server: %v", err)
		}
	}()

	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop
	log.Println("[server] draining workers and shutting down...")

	cancel() // tell workers/scheduler/reaper to stop
	pool.Wait()

	shutdownCtx, c2 := context.WithTimeout(context.Background(), 10*time.Second)
	defer c2()
	_ = httpServer.Shutdown(shutdownCtx)
	log.Println("[server] bye")
}
