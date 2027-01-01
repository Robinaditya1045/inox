// Command games runs the game tables, on their own so that nothing else Inox does can
// slow a hand down and a fault here can't stop a film. It shares the main backend's
// database, Redis and logins, and none of its room code.
package main

import (
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/auth"
	"github.com/inox/inox/backend/internal/config"
	"github.com/inox/inox/backend/internal/database"
	"github.com/inox/inox/backend/internal/game"
	"github.com/inox/inox/backend/pkg/logger"
)

func main() {
	if err := run(); err != nil {
		fmt.Fprintf(os.Stderr, "games: %v\n", err)
		os.Exit(1)
	}
}

func run() error {
	cfg, err := config.Load()
	if err != nil {
		return fmt.Errorf("configuration: %w", err)
	}
	logger.New(cfg.LogLevel)
	access, err := game.ParseAccess(cfg.GamesAccess, cfg.GamesTesters)
	if err != nil {
		return err
	}
	middleware.SetAllowedOrigins(cfg.CORSAllowedOrigins)

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	// Whatever starts this program starts it again, so it needn't wait for these itself.
	db, err := database.NewPostgresPool(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer db.Close()
	// A table waits only so long for its copy to be saved.
	redis, err := database.NewRedisClient(ctx, cfg.RedisURL, database.KeepDeadlines)
	if err != nil {
		return err
	}
	defer redis.Close()

	book := game.NewPostgres(db)
	var floor *game.Floor
	notices := game.NewNotices(redis, func(room string) { floor.LookAgain(room) })
	floor = game.NewFloor(game.Deps{
		Store: game.NewRedisStore(redis), History: book, Members: book,
		Marks: game.NewMarks(cfg.SessionSecret), Watch: notices.Watch,
	})
	go notices.Listen(ctx)

	// Tables first: a page that came back before its table would be told there is no hand.
	if err := floor.Resume(ctx); err != nil {
		return fmt.Errorf("resuming tables: %w", err)
	}

	sessions := auth.NewAuthService(auth.NewUserRepository(db), auth.NewSessionStore(redis))
	routes := &game.Routes{Floor: floor, Book: book, Access: access}
	server := &http.Server{
		Addr:              ":" + cfg.GamesHTTPPort,
		Handler:           routes.Handler(middleware.RequireAuth(sessions)),
		ReadHeaderTimeout: 10 * time.Second,
		IdleTimeout:       2 * time.Minute,
	}
	failed := make(chan error, 1)
	go func() {
		slog.Info("games are open", "addr", server.Addr, "access", cfg.GamesAccess)
		failed <- server.ListenAndServe()
	}()

	select {
	case err = <-failed:
	case <-ctx.Done():
		slog.Info("games are closing")
	}
	// Every table is already in Redis, so all there is to wait for is history being written.
	closing, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	floor.Stop(closing)
	if shutErr := server.Shutdown(closing); shutErr != nil && err == nil {
		err = shutErr
	}
	if errors.Is(err, http.ErrServerClosed) {
		return nil
	}
	return err
}
