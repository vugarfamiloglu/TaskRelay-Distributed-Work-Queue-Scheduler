package backoff

import (
	"math"
	"math/rand"
	"time"
)

// Exponential computes the next-retry delay using `base * 2^(attempt-1)`,
// capped at `max`, with ±20% jitter so a flood of failing jobs doesn't all
// retry at the exact same second.
//
//   base = 4s
//     attempt 1 -> ~4s
//     attempt 2 -> ~8s
//     attempt 3 -> ~16s
//     attempt 4 -> ~32s
//     attempt 5 -> ~64s
//     ... capped at `max`
func Exponential(attempt int, base, max time.Duration) time.Duration {
	if attempt < 1 {
		attempt = 1
	}
	// Compute as float64 to avoid overflow at high attempts.
	expBase := float64(base) * math.Pow(2, float64(attempt-1))
	if expBase > float64(max) {
		expBase = float64(max)
	}
	// ±20% jitter
	jitter := (rand.Float64()*0.4 - 0.2) * expBase
	d := time.Duration(expBase + jitter)
	if d < base/2 {
		d = base / 2
	}
	if d > max {
		d = max
	}
	return d
}
