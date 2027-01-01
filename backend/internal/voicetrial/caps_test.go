package voicetrial_test

import (
	"context"
	"encoding/json"
	"sync"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/voicetrial"
)

// slowRepository is the fake with a round trip after each count, as Postgres has.
type slowRepository struct {
	fakeRepository
	mu sync.Mutex
}

func (s *slowRepository) Others(ctx context.Context, userID string, startedAt time.Time) (int, int, error) {
	s.mu.Lock()
	theirs, all, err := s.fakeRepository.Others(ctx, userID, startedAt)
	s.mu.Unlock()
	time.Sleep(5 * time.Millisecond)
	return theirs, all, err
}

func (s *slowRepository) Save(ctx context.Context, userID string, startedAt time.Time, result json.RawMessage) (string, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.fakeRepository.Save(ctx, userID, startedAt, result)
}

func TestSave_KeepsToTheCapsWhenTrialsArriveTogether(t *testing.T) {
	repo := &slowRepository{}
	svc := voicetrial.NewService(repo)
	var wg sync.WaitGroup
	for minute := range 40 {
		wg.Go(func() { _, _ = svc.Save(context.Background(), "ana", startedAt(minute)) })
	}
	wg.Wait()
	if got := len(repo.trials); got != voicetrial.MaxPerPerson {
		t.Errorf("one person stored %d trials, want %d", got, voicetrial.MaxPerPerson)
	}
}
