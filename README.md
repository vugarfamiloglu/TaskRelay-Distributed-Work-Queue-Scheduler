# TaskRelay — Distributed Work Queue & Scheduler

> A reliable, embeddable background-job system in pure Go. Enqueue work, schedule it on cron, retry with exponential backoff, route the dead, and watch it all in a dense web console.

TaskRelay is the small, opinionated middle ground between `time.AfterFunc` and Redis-backed Sidekiq. One Go binary, one SQLite file, a worker pool that competes for jobs atomically, a cron scheduler, a dead-letter queue, and a control-plane UI that fits the operator's mental model: scan a lot of jobs fast, drill into one when something looks off.

No external broker. No AI. Just careful concurrency and ergonomic operations.

---

## What it gives you

| Feature | Detail |
|---|---|
| **Job queues** | Multiple named queues, FIFO within a priority. Default + arbitrary user queues. |
| **Priorities** | 1–10 per job; higher runs sooner. |
| **Retry + backoff** | Exponential `2^attempt × base ± jitter`, capped. Per-job `max_attempts`. |
| **Dead-letter** | Jobs that exhaust retries land in DLQ. Inspect, requeue, or delete. |
| **Cron scheduling** | Standard 5-field cron; missed-tick policy of choice; pause/resume. |
| **Worker pool** | N concurrent workers per process; competes for jobs via atomic claim. |
| **Lease + reaper** | Workers heartbeat their lease; stale leases get reclaimed (job re-runs). |
| **Web console** | Top-nav, dense table, slide-over detail drawer. No fluff. |
| **Admin token auth** | Single bearer token from env. No user accounts. |
| **Self-hosted** | One Go binary, one SQLite file. Runs anywhere. |

---

## Reliability model

A job is exactly one of these at any moment:

```
        ┌──────────┐
        │ scheduled│  (run_at in the future)
        └────┬─────┘
             ▼
        ┌──────────┐
        │  queued  │  (run_at ≤ now, waiting for a worker)
        └────┬─────┘
             │  worker claims (atomic SQL UPDATE)
             ▼
        ┌──────────┐
        │  running │  ← worker heartbeats lease
        └────┬─────┘
       ┌─────┴───────────────────────────────┐
   on success                          on error
       ▼                                     ▼
  ┌─────────┐                  attempts < max?
  │succeeded│                  ┌────┴────┐
  └─────────┘                yes         no
                              ▼           ▼
                       reschedule    ┌───────────┐
                       with backoff  │dead_letter│
                       → queued      └───────────┘
                                       (inspectable + requeueable)
```

### What happens if a worker dies

Workers extend their lease every 15 s. If a job's `claimed_until` passes without an extension, the **reaper** flips it back to `queued`. The job runs again — so handlers should be **idempotent**, or use the job ID as a dedup key.

### What happens on retry

A failed run records the error on the job's `last_error`, increments `attempts`, and either:
- Reschedules with `run_at = now + backoff(attempts)` (status → `queued`)
- Or, if `attempts ≥ max_attempts`, moves to `dead_letter` (status → `dead_letter`)

### What happens on a missed cron tick

If the server was down at 9:00:00 UTC and starts at 9:00:30, the scheduler doesn't fire a backfill — it just waits for the next tick. (Configurable per schedule if you actually want backfill.)

---

## Stack

| Layer | Technology |
|---|---|
| **Backend** | Go 1.22 · Gin · [modernc.org/sqlite](https://pkg.go.dev/modernc.org/sqlite) (pure Go, no CGO) · `robfig/cron/v3` |
| **Auth** | Single bearer admin token from env |
| **Frontend** | Next.js 14 · TypeScript · Tailwind CSS · IBM Plex Mono + IBM Plex Sans |
| **Layout** | Top app-bar tabs + table-first views + right-slide detail drawer (no sidebar) |
| **Modal** | Real `<Modal>` / `<ConfirmModal>` for every destructive action |

---

## Project layout

```
Distributed Work Queue and Scheduler/
├── backend/
│   ├── cmd/server/main.go
│   └── internal/
│       ├── api/                   # Gin handlers
│       ├── backoff/               # Exponential backoff with jitter
│       ├── config/                # env loader
│       ├── db/                    # SQLite + migrations
│       ├── models/                # Job, CronSchedule, Worker
│       └── queue/
│           ├── store.go           # Atomic claim, complete, fail, DLQ
│           ├── worker.go          # Worker pool + handlers
│           ├── scheduler.go       # Cron tick → enqueue
│           ├── reaper.go          # Reclaim stale leases
│           └── handlers.go        # Built-in demo handlers
│
├── frontend/
│   ├── app/
│   │   ├── (panel)/               # auth-gated tabs
│   │   │   ├── jobs/
│   │   │   ├── crons/
│   │   │   ├── workers/
│   │   │   ├── dead-letter/
│   │   │   └── enqueue/
│   │   ├── sign-in/
│   │   └── globals.css            # mission-control palette
│   ├── components/                # Topbar, JobsTable, JobDrawer, Modal, ConfirmModal, …
│   └── lib/
│
├── docker-compose.yml
└── README.md
```

---

## Quick start

### 1. Backend

```bash
cd backend
cp .env.example .env
# (edit ADMIN_TOKEN to a long random string)
go mod download
go run ./cmd/server
```

Listens on `http://localhost:7700`. The first boot seeds a few example handlers (email, http_call, compute) and a sample cron.

### 2. Frontend

```bash
cd frontend
cp .env.local.example .env.local
npm install --legacy-peer-deps
npm run dev
```

Open `http://localhost:3000` → paste your `ADMIN_TOKEN` → land in **Jobs**.

### 3. (Optional) Docker

```bash
docker compose up --build
```

---

## Sample: enqueue a job from another service

The HTTP API is the SDK. Anything that can POST JSON can enqueue work.

```bash
curl -X POST http://localhost:7700/api/jobs \
  -H "Authorization: Bearer $ADMIN_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "type": "send_email",
    "queue": "notifications",
    "priority": 8,
    "max_attempts": 5,
    "payload": {
      "to": "alice@example.com",
      "subject": "Welcome",
      "body": "Glad you joined."
    }
  }'
```

Response includes the `id`. The job is now `queued`. A worker picks it up within ~1 s. Watch the row turn `running` then `succeeded` in the dashboard.

---

## API reference

All `/api/*` routes require `Authorization: Bearer <ADMIN_TOKEN>`.

### Jobs
- `GET    /api/jobs?status=&queue=&type=&limit=&offset=`
- `GET    /api/jobs/:id`
- `POST   /api/jobs`                — enqueue
- `POST   /api/jobs/:id/cancel`     — mark cancelled (only if queued/scheduled)
- `POST   /api/jobs/:id/retry`      — reset attempts and requeue (from any terminal state)
- `DELETE /api/jobs/:id`            — purge (use sparingly)

### Crons
- `GET/POST/PATCH/DELETE /api/crons`

### Queues
- `GET   /api/queues`               — list with counts per status
- `POST  /api/queues/:name/pause`
- `POST  /api/queues/:name/resume`
- `POST  /api/queues/:name/drain`   — cancel everything in this queue

### Workers
- `GET /api/workers`                — currently registered processes + the job they're running

### Dead-letter
- `GET  /api/dlq`
- `POST /api/dlq/:id/requeue`
- `POST /api/dlq/requeue-all?queue=`

### Dashboard
- `GET /api/dashboard`              — counts, throughput, recent failures

---

## Configuration

`backend/.env`:

```env
PORT=7700
DATABASE_PATH=./taskrelay.db

# Single admin token — anything that hits /api/* must present it.
ADMIN_TOKEN=replace-me-with-a-long-random-string

# Worker pool
WORKER_COUNT=8
LEASE_DURATION_SECONDS=60
LEASE_HEARTBEAT_SECONDS=15
REAPER_INTERVAL_SECONDS=10
SCHEDULER_INTERVAL_SECONDS=2

# Retry policy defaults (overridable per job)
DEFAULT_MAX_ATTEMPTS=5
BACKOFF_BASE_SECONDS=4
BACKOFF_MAX_SECONDS=3600

# CORS
ALLOWED_ORIGINS=http://localhost:3000
```

---

## License

MIT — copy it, run it, change it.
