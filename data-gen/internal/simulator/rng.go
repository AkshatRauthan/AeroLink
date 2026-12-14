package simulator

import (
	"fmt"
	"math/rand/v2"
	"sync"

	"github.com/google/uuid"
)

type RNG struct {
	mu   sync.Mutex
	rand *rand.Rand
	seed uint64
}

func NewRNG(seed uint64) *RNG {
	return &RNG{
		rand: rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15)),
		seed: seed,
	}
}

func (r *RNG) Reseed(seed uint64) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.seed = seed
	r.rand = rand.New(rand.NewPCG(seed, seed^0x9e3779b97f4a7c15))
}

func (r *RNG) Seed() uint64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.seed
}

func (r *RNG) IntN(n int) int {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.rand.IntN(n)
}

func (r *RNG) Float64() float64 {
	r.mu.Lock()
	defer r.mu.Unlock()
	return r.rand.Float64()
}

// DeterministicUUID generates a repeatable UUIDv4-formatted ID from the seeded PRNG.
func (r *RNG) DeterministicUUID() string {
	r.mu.Lock()
	defer r.mu.Unlock()
	var b [16]byte
	for i := 0; i < 16; i += 8 {
		v := r.rand.Uint64()
		for j := 0; j < 8; j++ {
			b[i+j] = byte(v >> (j * 8))
		}
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	id, _ := uuid.FromBytes(b[:])
	return id.String()
}

func Pick[T any](r *RNG, items []T) T {
	return items[r.IntN(len(items))]
}

func FormatINR(amount float64) string {
	return fmt.Sprintf("%.2f", amount)
}
