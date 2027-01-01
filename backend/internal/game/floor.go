package game

import (
	"context"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/domain"
)

// ErrRoomGone says that a room has been deleted.
var ErrRoomGone = errors.New("the room is gone")

// History is what outlives a table, in Postgres.
type History interface {
	// Kept is what is known of a table that isn't open anywhere.
	Kept(ctx context.Context, room string) (*Kept, error)
	// Unfinished lists the rooms with a session that hasn't ended.
	Unfinished(ctx context.Context) ([]string, error)
	// Write keeps a record. Writing it twice changes nothing.
	Write(ctx context.Context, r Record) error
}

// Kept is a table as Postgres knows it: everything but the hand being played.
type Kept struct {
	Name     string
	Settings Settings
	Number   int            // of the last hand that was finished
	Session  *Session       // if there is one that hasn't ended
	Ended    string         // the last session, if that has
	Seats    map[string]int // where its players were sitting after that hand, by user ID
}

// after says whether k knows of something that came after a table was saved.
func (k *Kept) after(t *Table) bool {
	return k.Number > t.finished() || t.Session != nil && t.Session.ID == k.Ended
}

// Roster is who is in a room.
type Roster struct {
	Name  string
	Roles map[string]domain.Role // by user ID
}

// Members knows who is in which room.
type Members interface {
	// Roster returns ErrRoomGone for a room that was deleted.
	Roster(ctx context.Context, room string) (Roster, error)
}

// Deps are what a floor works with.
type Deps struct {
	Store   Store
	History History
	Members Members
	Marks   Marks
	// Watch, if there is one, is asked to call LookAgain when the members of a room
	// change, until the function it returns is called.
	Watch func(room string) (stop func())
}

// Floor is every open table. Each runs by itself, so a slow or broken one holds up nobody
// else.
type Floor struct {
	Deps
	ctx    context.Context // ends when the floor closes
	cancel context.CancelFunc
	wg     sync.WaitGroup

	mu     sync.Mutex // never held while waiting for a table
	tables map[string]*running
}

// NewFloor is a floor without tables.
func NewFloor(d Deps) *Floor {
	ctx, cancel := context.WithCancel(context.Background())
	return &Floor{Deps: d, ctx: ctx, cancel: cancel, tables: map[string]*running{}}
}

// Resume opens every table that was in use when the program last stopped.
func (f *Floor) Resume(ctx context.Context) error {
	live, err := f.Store.Live(ctx)
	if err != nil {
		return err
	}
	unfinished, err := f.History.Unfinished(ctx)
	if err != nil {
		return err
	}
	for _, room := range append(live, unfinished...) {
		r, err := f.open(ctx, room)
		if err != nil {
			slog.Error("a game table couldn't be resumed", "room_id", room, "error", err)
			continue
		}
		f.release(r)
	}
	return nil
}

// Stop saves every table and closes it. Players come back to it by themselves.
func (f *Floor) Stop(ctx context.Context) {
	f.mu.Lock()
	f.cancel()
	f.mu.Unlock()
	done := make(chan struct{})
	go func() {
		f.wg.Wait()
		close(done)
	}()
	select {
	case <-done:
	case <-ctx.Done():
		slog.Warn("stopped without waiting for every game table")
	}
}

// Serve takes a connection to a table, and returns when it has ended.
func (f *Floor) Serve(ctx context.Context, room string, c *Conn) {
	f.wg.Add(1)
	go func() {
		defer f.wg.Done()
		c.write()
	}()
	r, err := f.open(ctx, room)
	if err != nil {
		slog.Error("a game table couldn't be opened", "room_id", room, "error", err)
		c.close(websocket.CloseTryAgainLater, "")
		return
	}
	defer f.release(r)
	r.serve(c)
}

// Change gives a table other settings, if it is open. If it isn't they are only checked:
// it will find them in Postgres.
func (f *Floor) Change(ctx context.Context, room string, s Settings) error {
	if err := s.Check(); err != nil {
		return err
	}
	r := f.find(room)
	if r == nil {
		return nil
	}
	answer := make(chan error, 1)
	if !r.do(func(time.Time) bool {
		err := r.t.Change(s)
		answer <- err
		return err == nil
	}) {
		return nil
	}
	select {
	case err := <-answer:
		return err
	case <-r.gone:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// LookAgain is for when the members of a room may have changed, or the room may be gone.
// What is true is read from Postgres, so it doesn't matter who says so.
func (f *Floor) LookAgain(room string) {
	if r := f.find(room); r != nil {
		r.do(func(time.Time) bool {
			r.look()
			return false
		})
	}
}

// Summary is a table as the list of them shows it.
type Summary struct {
	Settings Settings `json:"settings"`
	Players  []Person `json:"players"`
	Hand     int      `json:"hand"`
	Playing  bool     `json:"playing"`
}

// Summaries is every open table, by room. It never waits for one.
func (f *Floor) Summaries() map[string]Summary {
	f.mu.Lock()
	defer f.mu.Unlock()
	all := map[string]Summary{}
	for id, r := range f.tables {
		if s := r.summary.Load(); s != nil {
			all[id] = *s
		}
	}
	return all
}

func (f *Floor) find(room string) *running {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.tables[room]
}

// open finds a table or opens it, and keeps it open until release.
func (f *Floor) open(ctx context.Context, room string) (*running, error) {
	f.mu.Lock()
	if err := f.ctx.Err(); err != nil {
		f.mu.Unlock()
		return nil, err
	}
	r := f.tables[room]
	if r == nil {
		r = newRunning(f, room)
		f.tables[room] = r
		f.wg.Add(1)
		go func() {
			defer f.wg.Done()
			r.run()
		}()
	}
	r.users++
	f.mu.Unlock()

	err := error(nil)
	select {
	case <-r.ready:
		err = r.err
	case <-ctx.Done():
		err = ctx.Err()
	}
	if err != nil {
		f.release(r)
		return nil, err
	}
	return r, nil
}

func (f *Floor) release(r *running) {
	f.mu.Lock()
	r.users--
	last := r.users == 0
	f.mu.Unlock()
	if last {
		r.do(func(time.Time) bool { return false }) // it may be able to close now
	}
}

func (f *Floor) used(r *running) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	return r.users > 0
}

// forget takes a table off the floor. It fails if somebody has just come to it, unless
// they are to be sent away.
func (f *Floor) forget(r *running, anyway bool) bool {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.users > 0 && !anyway {
		return false
	}
	if f.tables[r.id] == r {
		delete(f.tables, r.id)
	}
	return true
}
