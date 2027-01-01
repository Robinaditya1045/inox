package game

import (
	"context"
	"errors"

	"github.com/redis/go-redis/v9"
)

// Store keeps a copy of every table that is in use, so that a restart loses nothing.
type Store interface {
	Save(ctx context.Context, id string, b []byte) error
	// Load returns nil if there is no such table.
	Load(ctx context.Context, id string) ([]byte, error)
	Delete(ctx context.Context, id string) error
	// Live lists the tables there are copies of.
	Live(ctx context.Context) ([]string, error)
}

// redisStore is one hash with a field per table.
type redisStore struct {
	c   *redis.Client
	key string
}

// NewRedisStore keeps tables in Redis.
func NewRedisStore(c *redis.Client) Store { return &redisStore{c, "inox:game:tables"} }

func (s *redisStore) Save(ctx context.Context, id string, b []byte) error {
	return s.c.HSet(ctx, s.key, id, b).Err()
}

func (s *redisStore) Load(ctx context.Context, id string) ([]byte, error) {
	b, err := s.c.HGet(ctx, s.key, id).Bytes()
	if errors.Is(err, redis.Nil) {
		return nil, nil
	}
	return b, err
}

func (s *redisStore) Delete(ctx context.Context, id string) error {
	return s.c.HDel(ctx, s.key, id).Err()
}

func (s *redisStore) Live(ctx context.Context) ([]string, error) {
	return s.c.HKeys(ctx, s.key).Result()
}
