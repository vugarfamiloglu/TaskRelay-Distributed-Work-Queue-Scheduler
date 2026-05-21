package queue

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"math/rand"
	"net/http"
	"time"

	"github.com/taskrelay/backend/internal/models"
)

// RegisterBuiltins wires in a few demo handlers so the system is usable
// out of the box. Replace or extend in cmd/server/main.go.
func RegisterBuiltins(p *Pool) {
	p.Register("send_email", sendEmailHandler)
	p.Register("http_call", httpCallHandler)
	p.Register("compute",   computeHandler)
	p.Register("flaky_demo", flakyDemoHandler) // exists to show retry/backoff in the UI
}

// send_email — pretends to deliver an email. Useful for showing the system
// without wiring real SMTP for a demo.
//
// Payload: { "to": "...", "subject": "...", "body": "..." }
func sendEmailHandler(ctx context.Context, job *models.Job) error {
	var p struct {
		To      string `json:"to"`
		Subject string `json:"subject"`
		Body    string `json:"body"`
	}
	if err := json.Unmarshal([]byte(job.Payload), &p); err != nil {
		return fmt.Errorf("invalid payload: %w", err)
	}
	if p.To == "" {
		return errors.New("missing 'to'")
	}
	// Simulate work — keeps the dashboard interesting for at least a second.
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(500 * time.Millisecond):
	}
	log.Printf("[send_email] would send to=%s subject=%q", p.To, p.Subject)
	return nil
}

// http_call — POSTs JSON to a URL. Treats any non-2xx as a retryable error.
//
// Payload: { "url": "...", "method": "POST", "body": {...}, "headers": {...} }
func httpCallHandler(ctx context.Context, job *models.Job) error {
	var p struct {
		URL     string          `json:"url"`
		Method  string          `json:"method"`
		Body    json.RawMessage `json:"body"`
		Headers map[string]string `json:"headers"`
	}
	if err := json.Unmarshal([]byte(job.Payload), &p); err != nil {
		return fmt.Errorf("invalid payload: %w", err)
	}
	if p.URL == "" {
		return errors.New("missing 'url'")
	}
	if p.Method == "" {
		p.Method = "POST"
	}
	var bodyReader io.Reader
	if len(p.Body) > 0 {
		bodyReader = bytes.NewReader(p.Body)
	}
	req, err := http.NewRequestWithContext(ctx, p.Method, p.URL, bodyReader)
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("User-Agent", "TaskRelay/1.0")
	for k, v := range p.Headers {
		req.Header.Set(k, v)
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		b, _ := io.ReadAll(io.LimitReader(resp.Body, 1024))
		return fmt.Errorf("http %d: %s", resp.StatusCode, string(b))
	}
	return nil
}

// compute — adds two numbers from the payload. Mostly a smoke test.
//
// Payload: { "a": 1, "b": 2 }
func computeHandler(ctx context.Context, job *models.Job) error {
	var p struct{ A, B float64 }
	if err := json.Unmarshal([]byte(job.Payload), &p); err != nil {
		return fmt.Errorf("invalid payload: %w", err)
	}
	log.Printf("[compute] %f + %f = %f", p.A, p.B, p.A+p.B)
	return nil
}

// flaky_demo — fails the first N attempts to demonstrate retry + backoff
// behaviour in the dashboard.
//
// Payload: { "fail_until_attempt": 3 }
func flakyDemoHandler(ctx context.Context, job *models.Job) error {
	var p struct {
		FailUntilAttempt int `json:"fail_until_attempt"`
	}
	_ = json.Unmarshal([]byte(job.Payload), &p)
	if p.FailUntilAttempt <= 0 {
		p.FailUntilAttempt = 3
	}
	// attempts is the count BEFORE this run.
	if job.Attempts+1 < p.FailUntilAttempt {
		// Simulate variable work.
		time.Sleep(time.Duration(200+rand.Intn(400)) * time.Millisecond)
		return fmt.Errorf("intentional failure (attempt %d of expected %d)",
			job.Attempts+1, p.FailUntilAttempt)
	}
	return nil
}
