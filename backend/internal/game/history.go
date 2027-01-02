package game

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
	"github.com/inox/inox/backend/internal/room"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"
)

// Postgres is what is kept of games: which tables there are, their settings, and every
// finished hand and session. It also knows who is in a room, which is the main backend's
// to change.
type Postgres struct {
	db    *pgxpool.Pool
	rooms room.RoomRepository
}

// NewPostgres keeps games in a database.
func NewPostgres(db *pgxpool.Pool) *Postgres {
	return &Postgres{db: db, rooms: room.NewRoomRepository(db)}
}

// Write keeps a record. Each can arrive twice, after a crash, and the newest record of a
// session wins whatever order they come in.
func (p *Postgres) Write(ctx context.Context, r Record) error {
	err := pgx.BeginFunc(ctx, p.db, func(tx pgx.Tx) error {
		if err := writeSession(ctx, tx, r.Session); err != nil || r.Hand == nil {
			return err
		}
		return writeHand(ctx, tx, r.Session.ID, *r.Hand)
	})
	// What the database will never accept must not hold up everything after it.
	if pgErr := (*pgconn.PgError)(nil); errors.As(err, &pgErr) && (strings.HasPrefix(pgErr.Code, "22") || strings.HasPrefix(pgErr.Code, "23")) {
		slog.Error("a game record can't be kept", "session_id", r.Session.ID, "record", r.ID, "error", err)
		return nil
	}
	return err
}

func writeSession(ctx context.Context, tx pgx.Tx, s SessionRecord) error {
	// The room may have been deleted since.
	tag, err := tx.Exec(ctx, `
		INSERT INTO game_sessions (id, room_id, name, hands, started_at, ended_at, voice_understood, voice_cancelled, voice_missed)
		VALUES ($1, (SELECT id FROM rooms WHERE id = $2), $3, $4, $5, $6, $7, $8, $9)
		ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, hands = EXCLUDED.hands,
			ended_at = COALESCE(EXCLUDED.ended_at, game_sessions.ended_at),
			voice_understood = EXCLUDED.voice_understood, voice_cancelled = EXCLUDED.voice_cancelled, voice_missed = EXCLUDED.voice_missed
		WHERE game_sessions.hands <= EXCLUDED.hands
	`, s.ID, s.Room, s.Name, s.Hands, s.Started, orNull(s.Ended), s.Voice.Understood, s.Voice.Cancelled, s.Voice.Missed)
	if err != nil {
		return fmt.Errorf("session: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return nil // an older record than the one that is there
	}
	for _, p := range s.Players {
		seat := &p.Seat
		if p.Seat == AnySeat {
			seat = nil
		}
		if _, err := tx.Exec(ctx, `
			INSERT INTO game_session_players (session_id, user_id, username, seat, taken, chips, hands)
			SELECT $1, id, $3, $4, $5, $6, $7 FROM users WHERE id = $2
			ON CONFLICT (session_id, user_id) DO UPDATE SET username = EXCLUDED.username,
				seat = EXCLUDED.seat, taken = EXCLUDED.taken, chips = EXCLUDED.chips, hands = EXCLUDED.hands
		`, s.ID, p.User, p.Name, seat, p.Taken, p.Chips, p.Hands); err != nil {
			return fmt.Errorf("session player: %w", err)
		}
	}
	return nil
}

func writeHand(ctx context.Context, tx pgx.Tx, session string, h HandRecord) error {
	board := h.Board
	if board == nil {
		board = []poker.Card{}
	}
	// A hand that was played again after a crash has the number of the first, which stays.
	tag, err := tx.Exec(ctx, `
		INSERT INTO game_hands (session_id, number, small, big, ante, button, board, pots, moves, started_at, ended_at)
		VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
		ON CONFLICT (session_id, number) DO UPDATE SET ended_at = EXCLUDED.ended_at
		WHERE game_hands.ended_at = EXCLUDED.ended_at
	`, session, h.Number, h.Stakes.Small, h.Stakes.Big, h.Stakes.Ante, h.Button, asJSON(board), asJSON(h.Pots), asJSON(h.Moves), h.Started, h.Ended)
	if err != nil {
		return fmt.Errorf("hand: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return nil
	}
	for _, p := range h.Players {
		// Written again once somebody shows their cards, and never the other way.
		if _, err := tx.Exec(ctx, `
			INSERT INTO game_hand_players (session_id, number, seat, user_id, username, cards, shown, chips_before, chips_after)
			VALUES ($1, $2, $3, (SELECT id FROM users WHERE id = $4), $5, $6, $7, $8, $9)
			ON CONFLICT (session_id, number, seat) DO UPDATE SET shown = game_hand_players.shown OR EXCLUDED.shown
		`, session, h.Number, p.Seat, p.User, p.Name, asJSON(p.Cards), p.Shown, p.Before, p.After); err != nil {
			return fmt.Errorf("hand player: %w", err)
		}
	}
	return nil
}

// Unfinished lists the rooms whose last session hasn't ended.
func (p *Postgres) Unfinished(ctx context.Context) ([]string, error) {
	rows, err := p.db.Query(ctx, `
		SELECT room_id::text FROM (
			SELECT DISTINCT ON (room_id) room_id, ended_at FROM game_sessions
			WHERE room_id IS NOT NULL ORDER BY room_id, started_at DESC
		) last WHERE ended_at IS NULL
	`)
	if err != nil {
		return nil, fmt.Errorf("unfinished sessions: %w", err)
	}
	return pgx.CollectRows(rows, pgx.RowTo[string])
}

// Kept is a table as it was after its last finished hand.
func (p *Postgres) Kept(ctx context.Context, id string) (*Kept, error) {
	if !isID(id) {
		return nil, ErrRoomGone
	}
	k := &Kept{}
	var settings []byte
	var session *string
	var started, ended *time.Time
	var hands *int
	var voice VoiceCounts
	err := p.db.QueryRow(ctx, `
		SELECT r.name, t.settings, last.id::text, last.started_at, last.ended_at, last.hands,
			COALESCE(last.voice_understood, 0), COALESCE(last.voice_cancelled, 0), COALESCE(last.voice_missed, 0),
			(SELECT COALESCE(MAX(h.number), 0) FROM game_hands h JOIN game_sessions s ON s.id = h.session_id WHERE s.room_id = r.id)
		FROM rooms r
		LEFT JOIN game_tables t ON t.room_id = r.id
		LEFT JOIN LATERAL (
			SELECT * FROM game_sessions WHERE room_id = r.id ORDER BY started_at DESC LIMIT 1
		) last ON TRUE
		WHERE r.id = $1 AND r.kind = 'game'
	`, id).Scan(&k.Name, &settings, &session, &started, &ended, &hands, &voice.Understood, &voice.Cancelled, &voice.Missed, &k.Number)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrRoomGone
	}
	if err != nil {
		return nil, fmt.Errorf("game table: %w", err)
	}
	k.Settings = readSettings(settings)
	if session == nil {
		return k, nil
	}
	if ended != nil {
		k.Ended = *session
		return k, nil
	}

	k.Session = &Session{ID: *session, Started: started.UTC(), Hands: *hands, Players: map[string]*Player{}, Voice: voice}
	k.Seats = map[string]int{}
	rows, err := p.db.Query(ctx, `
		SELECT user_id::text, username, seat, taken, chips, hands FROM game_session_players WHERE session_id = $1
	`, *session)
	if err != nil {
		return nil, fmt.Errorf("session players: %w", err)
	}
	var user string
	var seat *int
	var player Player
	_, err = pgx.ForEachRow(rows, []any{&user, &player.Name, &seat, &player.Taken, &player.Chips, &player.Hands}, func() error {
		one := player
		k.Session.Players[user] = &one
		if seat != nil {
			k.Seats[user] = *seat
		}
		return nil
	})
	if err != nil {
		return nil, fmt.Errorf("session players: %w", err)
	}
	return k, nil
}

// Roster is who is in a game room right now.
func (p *Postgres) Roster(ctx context.Context, id string) (Roster, error) {
	if !isID(id) {
		return Roster{}, ErrRoomGone
	}
	rows, err := p.db.Query(ctx, `
		SELECT r.name, COALESCE(m.user_id::text, ''), COALESCE(m.role::text, '')
		FROM rooms r LEFT JOIN room_members m ON m.room_id = r.id
		WHERE r.id = $1 AND r.kind = 'game'
	`, id)
	if err != nil {
		return Roster{}, fmt.Errorf("roster: %w", err)
	}
	roster := Roster{Roles: map[string]domain.Role{}}
	var user string
	var role domain.Role
	tag, err := pgx.ForEachRow(rows, []any{&roster.Name, &user, &role}, func() error {
		if user != "" {
			roster.Roles[user] = role
		}
		return nil
	})
	if err != nil {
		return Roster{}, fmt.Errorf("roster: %w", err)
	}
	if tag.RowsAffected() == 0 {
		return Roster{}, ErrRoomGone
	}
	return roster, nil
}

// Create makes a room with a table in it.
func (p *Postgres) Create(ctx context.Context, owner, name string, private bool, s Settings) (string, error) {
	r := &domain.Room{Name: name, OwnerID: owner, IsPrivate: private, Kind: domain.RoomKindGame}
	if _, err := p.rooms.CreateRoomWithOwner(ctx, r, domain.DefaultPermissionsForRole(domain.RoleOwner)); err != nil {
		return "", err
	}
	if err := p.SaveSettings(ctx, r.ID, s); err != nil {
		// Nobody has seen it yet, and it isn't what they asked for.
		_ = p.rooms.DeleteRoom(ctx, r.ID)
		return "", err
	}
	return r.ID, nil
}

// SaveSettings is for the next time the table is opened.
func (p *Postgres) SaveSettings(ctx context.Context, id string, s Settings) error {
	if _, err := p.db.Exec(ctx, `
		INSERT INTO game_tables (room_id, settings) VALUES ($1, $2)
		ON CONFLICT (room_id) DO UPDATE SET settings = EXCLUDED.settings, updated_at = NOW()
	`, id, asJSON(s)); err != nil {
		return fmt.Errorf("table settings: %w", err)
	}
	return nil
}

// TableInfo is what the list of tables says about one.
type TableInfo struct {
	ID       string      `json:"id"`
	Name     string      `json:"name"`
	Private  bool        `json:"is_private"`
	Owner    string      `json:"owner_id"`
	Role     domain.Role `json:"role,omitempty"` // of whoever asks, if they are a member
	Settings Settings    `json:"settings"`
}

const mostTables = 100

// Tables are the public ones and everyone's own, which come first.
func (p *Postgres) Tables(ctx context.Context, user string) ([]TableInfo, error) {
	rows, err := p.db.Query(ctx, `
		SELECT r.id::text, r.name, r.is_private, r.owner_id::text, COALESCE(m.role::text, ''), t.settings
		FROM rooms r
		LEFT JOIN room_members m ON m.room_id = r.id AND m.user_id = $1
		LEFT JOIN game_tables t ON t.room_id = r.id
		WHERE r.kind = 'game' AND (NOT r.is_private OR m.user_id IS NOT NULL)
		ORDER BY m.user_id IS NULL, r.created_at DESC
		LIMIT $2
	`, user, mostTables)
	if err != nil {
		return nil, fmt.Errorf("game tables: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (TableInfo, error) {
		var info TableInfo
		var settings []byte
		err := row.Scan(&info.ID, &info.Name, &info.Private, &info.Owner, &info.Role, &settings)
		info.Settings = readSettings(settings)
		return info, err
	})
}

// PastHand is a finished hand as one person may see it.
type PastHand struct {
	Number  int              `json:"number"`
	Session string           `json:"session"`
	Stakes  poker.Stakes     `json:"stakes"`
	Button  int              `json:"button"`
	Board   []poker.Card     `json:"board"`
	Pots    []poker.Pot      `json:"pots"`
	Moves   []poker.Move     `json:"moves"`
	Started time.Time        `json:"started_at"`
	Ended   time.Time        `json:"ended_at"`
	Players []PastHandPlayer `json:"players"`
}

// PastHandPlayer has cards only if they are the reader's own or were shown.
type PastHandPlayer struct {
	Seat   int            `json:"seat"`
	ID     string         `json:"id"` // empty once the account is gone
	Name   string         `json:"name"`
	Cards  *[2]poker.Card `json:"cards"`
	Shown  bool           `json:"shown"`
	Before int            `json:"before"`
	After  int            `json:"after"`
}

// Hands are a table's finished hands before the one with this number, or the newest if it
// is 0. Cards nobody has shown are left behind in the database.
func (p *Postgres) Hands(ctx context.Context, id, reader string, before, limit int) ([]PastHand, error) {
	rows, err := p.db.Query(ctx, `
		SELECT h.number, h.session_id::text, h.small, h.big, h.ante, h.button, h.board, h.pots, h.moves, h.started_at, h.ended_at,
			(SELECT json_agg(json_build_object(
				'seat', p.seat, 'id', COALESCE(p.user_id::text, ''), 'name', p.username,
				'cards', CASE WHEN p.shown OR p.user_id = $2 THEN p.cards END,
				'shown', p.shown, 'before', p.chips_before, 'after', p.chips_after) ORDER BY p.seat)
			FROM game_hand_players p WHERE p.session_id = h.session_id AND p.number = h.number)
		FROM game_hands h JOIN game_sessions s ON s.id = h.session_id
		WHERE s.room_id = $1 AND ($3 = 0 OR h.number < $3)
		ORDER BY h.number DESC LIMIT $4
	`, id, reader, before, limit)
	if err != nil {
		return nil, fmt.Errorf("past hands: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (PastHand, error) {
		var h PastHand
		err := row.Scan(&h.Number, &h.Session, &h.Stakes.Small, &h.Stakes.Big, &h.Stakes.Ante, &h.Button, &h.Board, &h.Pots, &h.Moves, &h.Started, &h.Ended, &h.Players)
		return h, err
	})
}

// PastSession is how a sitting ended, with whoever won most first.
type PastSession struct {
	ID      string              `json:"id"`
	Room    string              `json:"room_id,omitempty"` // nothing once the table is deleted
	Name    string              `json:"name"`
	Hands   int                 `json:"hands"`
	Started time.Time           `json:"started_at"`
	Ended   time.Time           `json:"ended_at"`
	Players []PastSessionPlayer `json:"players"`
}

// PastSessionPlayer finished with Chips, having been given Taken.
type PastSessionPlayer struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Taken int    `json:"taken"`
	Chips int    `json:"chips"`
	Hands int    `json:"hands"`
}

const mostSessions = 50

// Sessions are a table's finished ones, the newest first.
func (p *Postgres) Sessions(ctx context.Context, id string) ([]PastSession, error) {
	return p.sessions(ctx, `s.room_id = $1`, id)
}

// Mine are the finished sessions somebody has played in, at any table.
func (p *Postgres) Mine(ctx context.Context, user string) ([]PastSession, error) {
	return p.sessions(ctx, `EXISTS (SELECT 1 FROM game_session_players m WHERE m.session_id = s.id AND m.user_id = $1 AND m.hands > 0)`, user)
}

func (p *Postgres) sessions(ctx context.Context, which, id string) ([]PastSession, error) {
	rows, err := p.db.Query(ctx, `
		SELECT s.id::text, COALESCE(s.room_id::text, ''), s.name, s.hands, s.started_at, s.ended_at,
			(SELECT COALESCE(json_agg(json_build_object(
				'id', p.user_id, 'name', p.username, 'taken', p.taken, 'chips', p.chips, 'hands', p.hands)
				ORDER BY p.chips - p.taken DESC, p.username), '[]')
			FROM game_session_players p WHERE p.session_id = s.id AND p.hands > 0)
		FROM game_sessions s
		WHERE s.ended_at IS NOT NULL AND s.hands > 0 AND `+which+`
		ORDER BY s.started_at DESC LIMIT $2
	`, id, mostSessions)
	if err != nil {
		return nil, fmt.Errorf("past sessions: %w", err)
	}
	return pgx.CollectRows(rows, func(row pgx.CollectableRow) (PastSession, error) {
		var s PastSession
		err := row.Scan(&s.ID, &s.Room, &s.Name, &s.Hands, &s.Started, &s.Ended, &s.Players)
		return s, err
	})
}

// readSettings falls back on the usual ones, for a table whose own are missing or from a
// version with other limits. A game with other blinds is better than none.
func readSettings(b []byte) Settings {
	s := Defaults()
	if b == nil {
		return s
	}
	if err := json.Unmarshal(b, &s); err != nil || s.Check() != nil {
		slog.Warn("a game table's settings can't be used", "settings", string(b), "error", err)
		return Defaults()
	}
	return s
}

func asJSON(v any) string {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err) // only this package's own types come here
	}
	return string(b)
}

func orNull(t time.Time) *time.Time {
	if t.IsZero() {
		return nil
	}
	return &t
}

// isID says whether a room's ID can be one at all. Postgres answers others with an error.
func isID(s string) bool { return uuid.Validate(s) == nil && len(s) == 36 }
