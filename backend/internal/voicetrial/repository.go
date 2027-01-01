package voicetrial

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Repository is the persistence contract for voice trials. It has no way to read one.
type Repository interface {
	// Others counts the trials besides the one this person started at startedAt.
	Others(ctx context.Context, userID string, startedAt time.Time) (theirs, all int, err error)
	// Save stores a result and returns its ID. Saving the same person's same start
	// again replaces it.
	Save(ctx context.Context, userID string, startedAt time.Time, result json.RawMessage) (string, error)
	// NeedsRecording fails with ErrNotFound when the trial isn't this person's.
	NeedsRecording(ctx context.Context, id, userID string) (bool, error)
	// SaveRecording fails with ErrNotFound when the trial isn't this person's.
	SaveRecording(ctx context.Context, id, userID string, wav []byte) error
}

type postgresRepository struct {
	db *pgxpool.Pool
}

// NewRepository constructs a PostgreSQL-backed voice trial repository.
func NewRepository(db *pgxpool.Pool) Repository {
	return &postgresRepository{db: db}
}

func (r *postgresRepository) Others(ctx context.Context, userID string, startedAt time.Time) (theirs, all int, err error) {
	err = r.db.QueryRow(ctx, `
		SELECT COUNT(*) FILTER (WHERE user_id = $1), COUNT(*)
		FROM voice_trials
		WHERE NOT (user_id = $1 AND started_at = $2)
	`, userID, startedAt).Scan(&theirs, &all)
	return theirs, all, err
}

func (r *postgresRepository) Save(ctx context.Context, userID string, startedAt time.Time, result json.RawMessage) (string, error) {
	var id string
	err := r.db.QueryRow(ctx, `
		INSERT INTO voice_trials (user_id, started_at, result)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id, started_at) DO UPDATE SET result = EXCLUDED.result
		RETURNING id
	`, userID, startedAt, result).Scan(&id)
	if err != nil {
		return "", fmt.Errorf("failed to store voice trial: %w", err)
	}
	return id, nil
}

func (r *postgresRepository) NeedsRecording(ctx context.Context, id, userID string) (bool, error) {
	var needs bool
	err := r.db.QueryRow(ctx, `
		SELECT recording IS NULL FROM voice_trials WHERE id::text = $1 AND user_id = $2
	`, id, userID).Scan(&needs)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, ErrNotFound
	}
	return needs, err
}

func (r *postgresRepository) SaveRecording(ctx context.Context, id, userID string, wav []byte) error {
	tag, err := r.db.Exec(ctx, `
		UPDATE voice_trials SET recording = $3 WHERE id = $1 AND user_id = $2 AND recording IS NULL
	`, id, userID, wav)
	// A malformed ID is as absent as an unknown one.
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) && pgErr.Code == "22P02" {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("failed to store voice trial recording: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return ErrNotFound
	}
	return nil
}
