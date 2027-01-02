// Package voicetrial takes in the results of the voice trial, in which people say
// poker commands to find out whether the speech listener is good enough to build the
// game on. It is temporary.
//
// It only takes in. Results and recordings are read in the database, on the server:
// they are people's voices, so nothing here hands them out.
package voicetrial

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"sync"
	"time"
)

// Together these keep the whole trial near 1 GB. The server has little disk to spare,
// and anyone with an account can reach the routes.
const (
	MaxResultBytes = 256 << 10
	// MaxRecordingBytes is a little over 20 minutes at 16 kHz and 16 bits.
	MaxRecordingBytes = 45 << 20
	MaxTrials         = 24
	MaxPerPerson      = 4
)

// resultVersion is the only shape of result there has been.
const resultVersion = 1

var (
	ErrInvalid  = errors.New("that isn't a voice trial result")
	ErrNotWAV   = errors.New("the recording must be a WAV file")
	ErrFull     = errors.New("the voice trial has all the results it can hold")
	ErrNotFound = errors.New("voice trial not found")
)

// Service decides what the trial accepts.
type Service struct {
	repo Repository
	// saving makes counting and storing one step, or trials sent together would all
	// count the same free places. One process takes them in.
	saving sync.Mutex
}

func NewService(repo Repository) *Service {
	return &Service{repo: repo}
}

// Save stores one person's result and returns its ID. Sending the same trial again
// replaces it, so it is safe to retry when the answer got lost.
func (s *Service) Save(ctx context.Context, userID string, result json.RawMessage) (string, error) {
	if len(result) > MaxResultBytes {
		return "", ErrInvalid
	}
	var head struct {
		Version   int       `json:"version"`
		StartedAt time.Time `json:"startedAt"`
	}
	if err := json.Unmarshal(result, &head); err != nil || head.Version != resultVersion || head.StartedAt.IsZero() {
		return "", ErrInvalid
	}

	s.saving.Lock()
	defer s.saving.Unlock()
	theirs, all, err := s.repo.Others(ctx, userID, head.StartedAt)
	if err != nil {
		return "", fmt.Errorf("failed to count voice trials: %w", err)
	}
	if theirs >= MaxPerPerson || all >= MaxTrials {
		return "", ErrFull
	}
	return s.repo.Save(ctx, userID, head.StartedAt, result)
}

// NeedsRecording says whether a person's own trial is still without one. It fails
// with ErrNotFound when the trial isn't theirs.
func (s *Service) NeedsRecording(ctx context.Context, id, userID string) (bool, error) {
	return s.repo.NeedsRecording(ctx, id, userID)
}

// SaveRecording stores the recording that goes with a person's own trial.
func (s *Service) SaveRecording(ctx context.Context, id, userID string, wav []byte) error {
	if !isWAV(wav) {
		return ErrNotWAV
	}
	return s.repo.SaveRecording(ctx, id, userID, wav)
}

// isWAV looks at the twelve bytes every WAV file starts with.
func isWAV(b []byte) bool {
	return len(b) >= 12 && bytes.Equal(b[:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WAVE"))
}
