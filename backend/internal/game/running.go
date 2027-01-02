package game

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"runtime/debug"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/game/poker"
)

const (
	saveWait  = 250 * time.Millisecond // a move waits this long for Redis, once
	loadWait  = 3 * time.Second
	queryWait = 5 * time.Second
)

// event is something happening to a table, on its own goroutine. It says whether anybody
// has to be told.
type event func(now time.Time) bool

// running is a table with its goroutine and everyone connected to it.
type running struct {
	f     *Floor
	id    string
	inbox chan event
	ready chan struct{} // closed once it is loaded, or can't be
	err   error         // why it can't; set before ready is closed
	gone  chan struct{} // closed when nobody reads the inbox any more
	users int           // who needs it to stay open; under f.mu

	summary atomic.Pointer[Summary]

	// From here on only its goroutine.
	t     *Table
	conns map[*Conn]bool
	saver saver
	good  []byte // the last copy that could be made and shown without trouble

	scribe  scribe
	handed  int // the last record given to the scribe
	written int // the last one it has written

	looking, lookAgain bool // for who is in the room
	lookedAfter        int  // which hand

	faults, faultyHand int
	broken             bool
}

func newRunning(f *Floor, id string) *running {
	return &running{
		f: f, id: id, inbox: make(chan event, 64), ready: make(chan struct{}), gone: make(chan struct{}),
		conns: map[*Conn]bool{}, lookedAfter: -1,
	}
}

// do has something done on the table's goroutine. It says whether there still is one.
func (r *running) do(e event) bool {
	select {
	case r.inbox <- e:
		return true
	case <-r.gone:
		return false
	}
}

func (r *running) run() {
	defer close(r.gone)
	if r.err = r.load(); r.err != nil {
		r.f.forget(r, true)
		close(r.ready)
		return
	}
	close(r.ready)
	if r.f.Watch != nil {
		defer r.f.Watch(r.id)()
	}

	timer := time.NewTimer(0)
	defer timer.Stop()
	everything := func(time.Time) bool { return true }
	for e := event(everything); ; {
		r.turn(e)
		if r.broken {
			r.giveUp()
			return
		}
		if r.idle() && !r.f.used(r) {
			r.saver.stop()
			ctx, cancel := context.WithTimeout(context.Background(), loadWait)
			if err := r.f.Store.Delete(ctx, r.id); err != nil {
				slog.Warn("the copy of a closed game table is still in redis", "room_id", r.id, "error", err)
			}
			cancel()
			if r.f.forget(r, false) {
				return
			}
			e = everything // somebody came meanwhile, and there is no copy any more
			continue
		}

		if w := r.t.Wake(); w.IsZero() {
			timer.Stop()
		} else {
			timer.Reset(max(time.Until(w), time.Millisecond))
		}
		e = nil
		select {
		case e = <-r.inbox:
		case <-timer.C:
		case <-r.f.ctx.Done():
			r.stop()
			return
		}
	}
}

// load gets the table from its copy in Redis. Postgres has to agree that nothing came
// after that: when Redis loses power it can come back with a copy from a minute before. If
// there is no good copy the table goes on from the last finished hand, which Postgres has.
func (r *running) load() error {
	ctx, cancel := context.WithTimeout(r.f.ctx, loadWait)
	defer cancel()
	b, err := r.f.Store.Load(ctx, r.id)
	if err != nil {
		return err
	}
	k, err := r.f.History.Kept(ctx, r.id)
	if errors.Is(err, ErrRoomGone) && b != nil {
		err = errors.Join(err, r.f.Store.Delete(ctx, r.id))
	}
	if err != nil {
		return err
	}
	now := time.Now()
	if b != nil {
		t, err := LoadTable(b, now)
		switch {
		case err != nil:
			slog.Error("the copy of a game table can't be read", "room_id", r.id, "error", err)
		case k.after(t):
			slog.Warn("the copy of a game table is older than its last hand", "room_id", r.id, "hand", t.Number, "finished", k.Number)
		default:
			r.t = t
			return nil
		}
	}
	r.t = Restore(r.id, k, now)
	return nil
}

// turn does one thing, and whatever is due. A fault in it stays at this table.
func (r *running) turn(e event) {
	defer func() {
		if p := recover(); p != nil {
			slog.Error("a game table failed", "room_id", r.id, "hand", r.t.Number, "fault", fmt.Sprint(p), "stack", string(debug.Stack()))
			r.repair()
		}
	}()
	r.handle(e)
}

func (r *running) handle(e event) {
	now := time.Now()
	changed := r.t.Advance(now)
	if e != nil && e(now) {
		changed = true
	}
	if r.t.Advance(now) {
		changed = true
	}
	r.t.Records = slices.DeleteFunc(r.t.Records, func(rec Record) bool { return rec.ID <= r.written })
	if changed {
		r.show(now)
	}
	r.keep()
	if !r.t.playing() && !r.t.Closed && r.lookedAfter != r.t.Number {
		r.lookedAfter = r.t.Number
		r.look()
	}
}

// show saves the table, and then lets everyone see it.
func (r *running) show(now time.Time) {
	b, err := r.t.Save(now)
	if err != nil {
		panic(err)
	}
	mark := r.f.Marks.Sign(r.t.position())
	views := make(map[*Conn]*State, len(r.conns))
	for c := range r.conns {
		s := r.t.View(c.Person.ID, now)
		s.Mark = mark
		views[c] = &s
	}
	r.saver.save(r.f, r.id, b)
	r.good = b
	for c, s := range views {
		c.show(s)
	}

	sum := &Summary{Settings: r.t.Settings, Players: []Person{}, Hand: r.t.Number, Playing: r.t.playing()}
	for _, s := range r.t.Seats {
		if s != nil {
			sum.Players = append(sum.Players, s.Person)
		}
	}
	r.summary.Store(sum)
}

// repair goes back to the last good copy. If that fails again in the same hand, the hand
// is cancelled, and if even that doesn't help the table is given up.
func (r *running) repair() {
	defer func() {
		if p := recover(); p != nil {
			slog.Error("a game table can't be repaired", "room_id", r.id, "fault", fmt.Sprint(p), "stack", string(debug.Stack()))
			r.broken = true
		}
	}()
	now := time.Now()
	t, err := LoadTable(r.good, now)
	if err != nil {
		panic(err)
	}
	if t.Number != r.faultyHand {
		r.faultyHand, r.faults = t.Number, 0
	}
	if r.faults++; r.faults > 2 {
		panic("it keeps failing")
	}
	r.t = t
	for c := range r.conns {
		t.Arrive(c.Person, c.Role, now)
	}
	if r.faults == 2 {
		t.Cancel(now)
	}
	r.handle(func(time.Time) bool { return true })
}

// giveUp closes a table that can't go on. It opens again from its last finished hand.
func (r *running) giveUp() {
	r.saver.stop()
	ctx, cancel := context.WithTimeout(context.Background(), loadWait)
	defer cancel()
	if err := r.f.Store.Delete(ctx, r.id); err != nil {
		slog.Warn("the copy of a broken game table is still in redis", "room_id", r.id, "error", err)
	}
	r.f.forget(r, true)
	for c := range r.conns {
		c.close(websocket.CloseInternalServerErr, "")
	}
}

// stop is the program stopping. The table goes on when it starts again.
func (r *running) stop() {
	r.saver.stop()
	if b, err := r.t.Save(time.Now()); err == nil {
		ctx, cancel := context.WithTimeout(context.Background(), loadWait)
		defer cancel()
		if err := r.f.Store.Save(ctx, r.id, b); err != nil {
			slog.Error("a game table wasn't saved before stopping", "room_id", r.id, "error", err)
		}
	}
	for c := range r.conns {
		c.close(websocket.CloseServiceRestart, "")
	}
}

// idle says whether nothing is lost by closing the table.
func (r *running) idle() bool {
	t := r.t
	empty := t.Closed || t.Session == nil && len(t.Queue) == 0 && len(t.Asking) == 0 &&
		!slices.ContainsFunc(t.Seats, func(s *Seat) bool { return s != nil })
	return empty && len(r.conns) == 0 && len(t.Records) == 0 && !r.looking
}

// serve hears one connection out.
func (r *running) serve(c *Conn) {
	go func() {
		select {
		case <-r.gone: // and if the table knew why, it has said so already
			c.close(websocket.CloseTryAgainLater, "")
		case <-c.bye:
		}
	}()
	r.do(func(now time.Time) bool {
		if r.t.Closed {
			c.close(CloseRoomGone, "")
			return false
		}
		if p, ok := r.f.Marks.Read(c.Seen); ok && p.Table == r.id && r.t.frozen() && p.after(r.t.position()) {
			r.rewind(p, now)
		}
		r.conns[c] = true
		r.t.Arrive(c.Person, c.Role, now)
		r.look() // they may have been kicked on their way in
		return true
	})
	c.read(func(kind string, payload json.RawMessage) {
		r.do(func(now time.Time) bool { return r.conns[c] && r.hear(c, kind, payload, now) })
	})
	c.close(websocket.CloseNormalClosure, "")
	r.do(func(now time.Time) bool {
		if !r.conns[c] {
			return false // sent away
		}
		delete(r.conns, c)
		r.t.Depart(c.Person.ID, now)
		return true
	})
}

// hear deals with a message. Only what is listed here means anything.
func (r *running) hear(c *Conn, kind string, payload json.RawMessage, now time.Time) bool {
	user := c.Person.ID
	var m struct {
		Seat   int        `json:"seat"`
		Post   bool       `json:"post"`
		Out    bool       `json:"out"`
		Hand   int        `json:"hand"`
		Turn   int        `json:"turn"`
		Action poker.Kind `json:"action"`
		To     int        `json:"to"`
		What   string     `json:"what"`
		HostCommand
	}
	switch kind {
	case "GAME_SIT", "GAME_SIT_OUT", "GAME_ACTION", "GAME_SHOW", "GAME_HOST", "GAME_SPEAKING", "GAME_VOICE_COUNT":
		if json.Unmarshal(payload, &m) != nil {
			return false
		}
	}

	var err error
	switch kind {
	case "GAME_SIT":
		err = r.t.Sit(user, m.Seat, m.Post, now)
	case "GAME_STAND":
		err = r.t.Stand(user, now)
	case "GAME_SIT_OUT":
		err = r.t.SitOut(user, m.Out, m.Post, now)
	case "GAME_TOP_UP":
		err = r.t.TopUp(user, now)
	case "GAME_ACTION":
		err = r.t.Act(user, m.Hand, m.Turn, poker.Action{Kind: m.Action, To: m.To}, now)
	case "GAME_SHOW":
		err = r.t.Show(user, m.Hand, now)
	case "GAME_HOST":
		err = r.t.Host(user, m.HostCommand, now)
	case "GAME_SPEAKING":
		err = r.t.Speaking(user, m.Hand, m.Turn, now)
	case "GAME_VOICE_COUNT":
		r.t.HeardVoice(user, m.What)
		return false // it changes nothing anybody sees
	default:
		return false
	}
	var no *Refusal
	if errors.As(err, &no) {
		c.refuse(Rejected{For: kind, Hand: m.Hand, Turn: m.Turn, Code: no.Code, Message: no.Message})
	}
	return err == nil
}

// rewind is for a table that is behind what a page has seen, because Redis lost some of it
// and Postgres, which knows finished hands, couldn't tell. Nobody knows what happened in
// between, so that hand is cancelled.
func (r *running) rewind(seen Position, now time.Time) {
	slog.Warn("a game table is behind what somebody saw", "room_id", r.id, "hand", r.t.Number, "seen", seen.Hand)
	finished := r.t.finished()
	r.t.Cancel(now)
	r.t.Number, r.t.Turn = max(r.t.Number, seen.Hand), max(r.t.Turn, seen.Turn)
	if seen.Hand > finished {
		r.t.Cancelled = seen.Hand
	}
}

// look reads who is in the room: before every hand, and when something may have changed.
func (r *running) look() {
	if r.looking {
		r.lookAgain = true
		return
	}
	r.looking, r.lookAgain = true, false
	// Only these are judged by the answer. Somebody may join while it is on its way.
	known := r.t.everybody()
	r.f.wg.Add(1)
	go func() {
		defer r.f.wg.Done()
		ctx, cancel := context.WithTimeout(r.f.ctx, queryWait)
		defer cancel()
		roster, err := r.f.Members.Roster(ctx, r.id)
		r.do(func(now time.Time) bool {
			r.looking = false
			if r.lookAgain {
				r.look()
			}
			if errors.Is(err, ErrRoomGone) {
				r.t.Close(now)
				r.sendAway("", CloseRoomGone)
				return true
			}
			if err != nil {
				slog.Warn("a game table plays on without knowing its members", "room_id", r.id, "error", err)
				return false
			}
			changed := r.t.Name != roster.Name
			r.t.Name = roster.Name
			for _, user := range known {
				role, in := roster.Roles[user]
				if !in {
					r.t.Remove(user, now)
					r.sendAway(user, CloseRemoved)
					changed = true
				} else if r.t.SetRole(user, role) {
					changed = true
				}
				for c := range r.conns {
					if c.Person.ID == user {
						c.Role = role
					}
				}
			}
			return changed
		})
	}()
}

// sendAway closes the connections of one person, or of everyone.
func (r *running) sendAway(user string, code int) {
	for c := range r.conns {
		if user == "" || c.Person.ID == user {
			delete(r.conns, c)
			c.close(code, "")
		}
	}
}

// keep gives new records to the scribe.
func (r *running) keep() {
	for _, rec := range r.t.Records {
		if rec.ID > r.handed {
			r.handed = rec.ID
			r.scribe.add(r, rec)
		}
	}
}

// scribe writes records to Postgres, in order, for as long as it takes. Nobody waits for
// it. What it hasn't written when the program stops is still in the saved table.
type scribe struct {
	mu    sync.Mutex
	queue []Record
	busy  bool
}

func (s *scribe) add(r *running, rec Record) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.queue = append(s.queue, rec)
	if s.busy {
		return
	}
	s.busy = true
	r.f.wg.Add(1)
	go func() {
		defer r.f.wg.Done()
		s.work(r)
	}()
}

func (s *scribe) work(r *running) {
	const longest = 30 * time.Second
	wait := time.Second
	for {
		s.mu.Lock()
		if len(s.queue) == 0 {
			s.busy = false
			s.mu.Unlock()
			return
		}
		rec := s.queue[0]
		s.mu.Unlock()

		ctx, cancel := context.WithTimeout(r.f.ctx, queryWait)
		err := r.f.History.Write(ctx, rec)
		cancel()
		if err != nil {
			slog.Error("a finished hand isn't in postgres yet", "room_id", r.id, "session_id", rec.Session.ID, "error", err)
			select {
			case <-time.After(wait):
			case <-r.f.ctx.Done():
				return
			}
			wait = min(2*wait, longest)
			continue
		}
		wait = time.Second
		s.mu.Lock()
		s.queue = s.queue[1:]
		s.mu.Unlock()
		r.do(func(time.Time) bool {
			r.written = rec.ID
			return false
		})
	}
}

// saver puts copies in Redis. Moves wait for it, until Redis fails once. Then play goes on
// without, and it tries every second to catch up.
type saver struct {
	mu      sync.Mutex
	newest  []byte
	version int
	behind  bool
	stopped chan struct{} // tells the one catching up to stop
	done    chan struct{} // and it has
}

func (s *saver) save(f *Floor, id string, b []byte) {
	s.mu.Lock()
	s.newest = b
	s.version++
	behind := s.behind
	s.mu.Unlock()
	if behind {
		return
	}
	ctx, cancel := context.WithTimeout(f.ctx, saveWait)
	defer cancel()
	err := f.Store.Save(ctx, id, b)
	if err == nil || f.ctx.Err() != nil {
		return
	}
	slog.Error("a game table plays on without being saved", "room_id", id, "error", err)
	s.mu.Lock()
	s.behind, s.stopped, s.done = true, make(chan struct{}), make(chan struct{})
	s.mu.Unlock()
	go s.catchUp(f, id, s.stopped, s.done)
}

func (s *saver) catchUp(f *Floor, id string, stopped, done chan struct{}) {
	defer close(done)
	for {
		select {
		case <-time.After(time.Second):
		case <-stopped:
			return
		}
		s.mu.Lock()
		b, version := s.newest, s.version
		s.mu.Unlock()
		ctx, cancel := context.WithTimeout(f.ctx, loadWait)
		err := f.Store.Save(ctx, id, b)
		cancel()
		if err != nil {
			continue
		}
		s.mu.Lock()
		if version == s.version {
			s.behind = false
			s.mu.Unlock()
			slog.Info("a game table is saved again", "room_id", id)
			return
		}
		s.mu.Unlock()
	}
}

// stop makes sure that nothing is being saved any more.
func (s *saver) stop() {
	s.mu.Lock()
	behind, stopped, done := s.behind, s.stopped, s.done
	s.behind = false
	s.mu.Unlock()
	if behind {
		close(stopped)
		<-done
	}
}
