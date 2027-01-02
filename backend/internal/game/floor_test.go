package game

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"maps"
	"os"
	"slices"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
)

// house is a floor with everything around it made up: storage in memory, sockets that are
// channels, and a clock that jumps to whatever is next.
type house struct {
	t *testing.T
	*Floor
	store   *memStore
	history *memHistory
	members *memMembers
	marks   Marks
}

func inHouse(t *testing.T, f func(t *testing.T, h *house)) {
	t.Helper()
	synctest.Test(t, func(t *testing.T) {
		h := &house{
			t: t, marks: NewMarks("secret"),
			store:   &memStore{tables: map[string][]byte{}},
			history: &memHistory{kept: map[string]*Kept{}},
			members: &memMembers{roles: map[string]domain.Role{}},
		}
		h.open()
		defer h.close()
		f(t, h)
	})
}

func (h *house) open() {
	h.Floor = NewFloor(Deps{Store: h.store, History: h.history, Members: h.members, Marks: h.marks})
	if err := h.Resume(h.t.Context()); err != nil {
		h.t.Fatal(err)
	}
	synctest.Wait()
}

func (h *house) close() {
	h.store.fail(nil, 0)
	h.history.fail(nil)
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	h.Stop(ctx)
}

// crash is the program dying without a word.
func (h *house) crash() {
	h.store.fail(errors.New("crashed"), 0)
	h.history.fail(errors.New("crashed"))
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	h.Stop(ctx)
	h.store.fail(nil, 0)
	h.history.fail(nil)
}

// join connects somebody and waits for the table.
func (h *house) join(name string, role domain.Role, seen ...string) *page {
	h.t.Helper()
	h.members.set(name, role)
	p := &page{t: h.t, name: name, in: make(chan []byte), closed: make(chan struct{})}
	p.deadline = time.NewTimer(time.Hour)
	c := NewConn(p, Person{ID: name, Name: name}, role)
	if len(seen) > 0 {
		c.Seen = seen[0]
	}
	go h.Serve(h.t.Context(), "room", c)
	go p.beat()
	synctest.Wait()
	return p
}

// dealt is a house with these people sitting and the first hand out.
func (h *house) dealt(names ...string) map[string]*page {
	h.t.Helper()
	at := map[string]*page{}
	for i, name := range names {
		role := domain.RoleMember
		if i == 0 {
			role = domain.RoleOwner
		}
		at[name] = h.join(name, role)
		at[name].send("GAME_SIT", map[string]any{"seat": i})
	}
	at[names[0]].send("GAME_HOST", map[string]any{"do": "start"})
	if s := at[names[0]].state(); s.Hand == nil || s.Hand.Number != 1 {
		h.t.Fatalf("no hand was dealt: %+v", s)
	}
	return at
}

// toAct is the page of whoever has to decide.
func toAct(at map[string]*page) *page {
	for _, p := range at {
		if s := p.state(); s.Me.Options != nil {
			return p
		}
	}
	return nil
}

// page is a browser with the table open. It answers beats by itself.
type page struct {
	t        *testing.T
	name     string
	in       chan []byte
	closed   chan struct{}
	once     sync.Once
	deadline *time.Timer

	mu     sync.Mutex
	got    []State
	notes  []Rejected
	code   int
	silent bool          // doesn't answer beats any more
	stuck  chan struct{} // nothing can be written until this is closed
}

func (p *page) ReadMessage() (int, []byte, error) {
	select {
	case b := <-p.in:
		return websocket.TextMessage, b, nil
	case <-p.closed:
		return 0, nil, io.EOF
	case <-p.deadline.C:
		return 0, nil, os.ErrDeadlineExceeded
	}
}

func (p *page) WriteMessage(kind int, b []byte) error {
	p.mu.Lock()
	stuck := p.stuck
	p.mu.Unlock()
	if stuck != nil {
		select {
		case <-stuck:
		case <-p.closed:
			return io.EOF
		}
	}
	p.mu.Lock()
	defer p.mu.Unlock()
	if kind == websocket.CloseMessage {
		if len(b) >= 2 {
			p.code = int(b[0])<<8 | int(b[1])
		}
		return nil
	}
	var m struct {
		Type    string
		Payload json.RawMessage
	}
	if err := json.Unmarshal(b, &m); err != nil {
		p.t.Errorf("%s is sent %s", p.name, b)
	}
	switch m.Type {
	case "GAME_STATE":
		var s State
		if err := json.Unmarshal(m.Payload, &s); err != nil {
			p.t.Error(err)
		}
		if n := len(p.got); n > 0 && s.N <= p.got[n-1].N {
			p.t.Errorf("%s is sent state %d after %d", p.name, s.N, p.got[n-1].N)
		}
		p.got = append(p.got, s)
	case "GAME_REJECTED":
		var r Rejected
		if err := json.Unmarshal(m.Payload, &r); err != nil {
			p.t.Error(err)
		}
		p.notes = append(p.notes, r)
	case "GAME_BEAT":
		if !p.silent {
			go p.raw(`{"type":"GAME_BEAT"}`)
		}
	}
	return nil
}

func (p *page) SetReadDeadline(at time.Time) error { p.deadline.Reset(time.Until(at)); return nil }
func (p *page) SetWriteDeadline(time.Time) error   { return nil }
func (p *page) Close() error                       { p.once.Do(func() { close(p.closed) }); return nil }

// beat is here so that a page with nothing to say still has a goroutine to stop.
func (p *page) beat() { <-p.closed }

func (p *page) raw(s string) {
	select {
	case p.in <- []byte(s):
	case <-p.closed:
	}
}

func (p *page) send(kind string, payload any) {
	p.t.Helper()
	b, err := json.Marshal(map[string]any{"type": kind, "payload": payload})
	if err != nil {
		p.t.Fatal(err)
	}
	p.raw(string(b))
	synctest.Wait()
}

func (p *page) act(kind poker.Kind, to ...int) {
	p.t.Helper()
	s := p.state()
	m := map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn, "action": kind}
	if len(to) > 0 {
		m["to"] = to[0]
	}
	p.send("GAME_ACTION", m)
}

// state is the newest thing on this page.
func (p *page) state() State {
	p.mu.Lock()
	defer p.mu.Unlock()
	if len(p.got) == 0 {
		p.t.Helper()
		p.t.Fatalf("%s was never sent a table", p.name)
	}
	return p.got[len(p.got)-1]
}

func (p *page) count() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return len(p.got)
}

func (p *page) closeCode() int {
	p.mu.Lock()
	defer p.mu.Unlock()
	return p.code
}

func (p *page) leave() { _ = p.Close(); synctest.Wait() }

type memStore struct {
	mu     sync.Mutex
	tables map[string][]byte
	err    error
	slow   time.Duration
	saves  int
}

func (s *memStore) fail(err error, slow time.Duration) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.err, s.slow = err, slow
}

func (s *memStore) wait(ctx context.Context) error {
	s.mu.Lock()
	slow := s.slow
	s.mu.Unlock()
	select {
	case <-time.After(slow):
	case <-ctx.Done():
		return ctx.Err()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.err
}

func (s *memStore) Save(ctx context.Context, id string, b []byte) error {
	if err := s.wait(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.tables[id] = slices.Clone(b)
	s.saves++
	return nil
}

func (s *memStore) Load(ctx context.Context, id string) ([]byte, error) {
	if err := s.wait(ctx); err != nil {
		return nil, err
	}
	return s.copyOf(id), nil
}

func (s *memStore) Delete(ctx context.Context, id string) error {
	if err := s.wait(ctx); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	delete(s.tables, id)
	return nil
}

func (s *memStore) Live(ctx context.Context) ([]string, error) {
	if err := s.wait(ctx); err != nil {
		return nil, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return slices.Collect(maps.Keys(s.tables)), nil
}

func (s *memStore) copyOf(id string) []byte {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.tables[id]
}

// turn is the decision the saved copy is waiting for.
func (s *memStore) turn(t *testing.T) int {
	t.Helper()
	saved, err := LoadTable(s.copyOf("room"), time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return saved.Turn
}

type memHistory struct {
	mu      sync.Mutex
	kept    map[string]*Kept
	records []Record
	err     error
}

func (m *memHistory) fail(err error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.err = err
}

func (m *memHistory) Kept(_ context.Context, room string) (*Kept, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.err != nil {
		return nil, m.err
	}
	if k := m.kept[room]; k != nil {
		return k, nil
	}
	return &Kept{Name: "Friday poker", Settings: Defaults()}, nil
}

// newest is what Postgres would know after the last record of a session with this many hands.
func (m *memHistory) newest(hands int) *Kept {
	m.mu.Lock()
	defer m.mu.Unlock()
	r := m.records[len(m.records)-1].Session
	k := &Kept{Name: r.Name, Settings: Defaults(), Number: hands, Seats: map[string]int{}}
	k.Session = &Session{ID: r.ID, Started: r.Started, Hands: r.Hands, Players: map[string]*Player{}}
	for _, p := range r.Players {
		k.Session.Players[p.User] = &Player{Name: p.Name, Taken: p.Taken, Chips: p.Chips, Hands: p.Hands}
		k.Seats[p.User] = p.Seat
	}
	return k
}

func (m *memHistory) Unfinished(context.Context) ([]string, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	return slices.Collect(maps.Keys(m.kept)), m.err
}

func (m *memHistory) Write(_ context.Context, r Record) error {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.err != nil {
		return m.err
	}
	m.records = append(m.records, r)
	return nil
}

func (m *memHistory) hands() []int {
	m.mu.Lock()
	defer m.mu.Unlock()
	var n []int
	for _, r := range m.records {
		if r.Hand != nil {
			n = append(n, r.Hand.Number)
		}
	}
	return n
}

type memMembers struct {
	mu    sync.Mutex
	roles map[string]domain.Role
	gone  bool
	err   error
}

func (m *memMembers) set(name string, role domain.Role) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if role == "" {
		delete(m.roles, name)
	} else {
		m.roles[name] = role
	}
}

func (m *memMembers) delete() {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.gone = true
}

func (m *memMembers) Roster(context.Context, string) (Roster, error) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.gone {
		return Roster{}, ErrRoomGone
	}
	return Roster{Name: "Friday poker", Roles: maps.Clone(m.roles)}, m.err
}

func TestAHandOverTheSocket(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		for range 2 {
			toAct(at).act(poker.Fold)
		}
		for name, p := range at {
			if s := p.state(); s.Hand.Stage != poker.Over || s.Me.ID != name {
				t.Errorf("%s sees %+v", name, s.Hand)
			}
		}
		synctest.Wait()
		if got := h.history.hands(); !slices.Equal(got, []int{1}) {
			t.Errorf("written: %v", got)
		}
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if s := at["mei"].state(); s.Hand.Number != 2 {
			t.Errorf("hand %d", s.Hand.Number)
		}
		// Two tabs, one person: the same cards, and the first move counts.
		p := toAct(at)
		second := h.join(p.name, domain.RoleMember)
		if a, b := p.state().Hand.Cards, second.state().Hand.Cards; len(a) != 1 || !maps.Equal(a, b) {
			t.Errorf("two tabs see %v and %v", a, b)
		}
		turn := p.state().Hand.Turn
		p.act(poker.Call)
		second.send("GAME_ACTION", map[string]any{"hand": 2, "turn": turn, "action": "fold"})
		if s := second.state(); s.Hand.Players[s.Me.Seat].Folded || len(second.notes) != 0 {
			t.Errorf("the second move counted, or was answered: %+v", second.notes)
		}
	})
}

func TestARefusalIsForOnePersonAlone(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		p := toAct(at)
		before := p.count()
		p.act(poker.Raise, 11)
		if len(p.notes) != 1 || p.notes[0].Code != "min" || p.notes[0].For != "GAME_ACTION" || p.notes[0].Turn != p.state().Hand.Turn {
			t.Errorf("answered %+v", p.notes)
		}
		for _, other := range at {
			if other != p && len(other.notes) != 0 {
				t.Errorf("%s is told too", other.name)
			}
		}
		if p.count() != before {
			t.Error("nothing changed, and a table was sent")
		}
	})
}

func TestAMoveIsSavedBeforeAnybodySeesIt(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		h.store.fail(nil, 100*time.Millisecond)
		p := toAct(at)
		turn := p.state().Hand.Turn
		p.act(poker.Call)
		time.Sleep(99 * time.Millisecond)
		synctest.Wait()
		for name, q := range at {
			if q.state().Hand.Turn != turn {
				t.Errorf("%s saw the move before it was saved", name)
			}
		}
		time.Sleep(time.Millisecond)
		synctest.Wait()
		for name, q := range at {
			if q.state().Hand.Turn != turn+1 || h.store.turn(t) != turn+1 {
				t.Errorf("%s sees turn %d, %d is saved", name, q.state().Hand.Turn, h.store.turn(t))
			}
		}
	})
}

func TestPlayGoesOnWithoutRedis(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		h.store.fail(nil, time.Hour) // not down, which would be noticed at once, but stuck
		p := toAct(at)
		p.act(poker.Call)
		time.Sleep(250 * time.Millisecond)
		synctest.Wait()
		if at["robin"].state().Hand.Turn != 2 {
			t.Fatal("play waits for Redis")
		}
		saved := h.store.turn(t)
		toAct(at).act(poker.Call) // no waiting at all this time
		if got := at["robin"].state().Hand.Turn; got != 3 {
			t.Errorf("turn %d", got)
		}
		if h.store.turn(t) != saved {
			t.Fatal("this test proves nothing")
		}
		h.store.fail(nil, 0)
		time.Sleep(4 * time.Second)
		synctest.Wait()
		if got := h.store.turn(t); got != 3 {
			t.Errorf("turn %d was saved once Redis was back", got)
		}
		// And from now on moves are saved first again.
		h.store.fail(nil, 100*time.Millisecond)
		toAct(at).act(poker.Check)
		if at["robin"].state().Hand.Turn != 3 {
			t.Error("a move was shown before it was saved")
		}
		time.Sleep(time.Second)
	})
}

func TestPlayGoesOnWithoutPostgres(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		h.history.fail(errors.New("down"))
		h.members.mu.Lock()
		h.members.err = errors.New("down")
		h.members.mu.Unlock()
		for range 3 {
			toAct(at).act(poker.Fold)
			time.Sleep(5 * time.Second)
			synctest.Wait()
		}
		if s := at["asha"].state(); s.Hand.Number != 4 || len(h.history.hands()) != 0 {
			t.Fatalf("hand %d, written %v", s.Hand.Number, h.history.hands())
		}
		h.history.fail(nil)
		time.Sleep(30 * time.Second)
		synctest.Wait()
		if got := h.history.hands(); !slices.Equal(got, []int{1, 2, 3}) {
			t.Errorf("written: %v", got)
		}
	})
}

func TestUnwrittenHandsSurviveARestart(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		h.history.fail(errors.New("down"))
		toAct(at).act(poker.Fold)
		h.crash()
		h.open()
		time.Sleep(2 * time.Second)
		synctest.Wait()
		if got := h.history.hands(); !slices.Equal(got, []int{1}) {
			t.Errorf("written: %v", got)
		}
	})
}

func TestASlowReaderSkipsToTheNewestTable(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		slow := h.join("tom", domain.RoleMember)
		stuck := make(chan struct{})
		slow.mu.Lock()
		slow.stuck = stuck
		slow.mu.Unlock()
		for range 4 {
			if p := toAct(at); p.state().Me.Options.Check {
				p.act(poker.Check)
			} else {
				p.act(poker.Call)
			}
			time.Sleep(time.Second)
			synctest.Wait()
		}
		before := slow.count()
		slow.mu.Lock()
		slow.stuck = nil
		slow.mu.Unlock()
		close(stuck)
		synctest.Wait()
		if got, want := slow.state().Hand.Turn, at["robin"].state().Hand.Turn; got != want {
			t.Errorf("sees turn %d, want %d", got, want)
		}
		if n := slow.count() - before; n > 2 {
			t.Errorf("had to go through %d tables", n)
		}
	})
}

func TestADeadConnectionIsNoticed(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		at["asha"].mu.Lock()
		at["asha"].silent = true
		at["asha"].mu.Unlock()
		time.Sleep(12 * time.Second)
		synctest.Wait()
		if s := at["robin"].state(); s.Seats[1].Here || !s.Seats[0].Here {
			t.Errorf("seats: %+v, %+v", s.Seats[0], s.Seats[1])
		}
		time.Sleep(5 * time.Minute)
		synctest.Wait()
		if s := at["robin"].state(); !s.Seats[0].Here {
			t.Error("somebody who answers every beat was thrown out")
		}
	})
}

func TestVoiceMessages(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		p := toAct(at)
		before := p.count()
		p.send("GAME_VOICE_COUNT", map[string]any{"what": "missed"})
		if p.count() != before {
			t.Error("a count is nobody's business")
		}
		if got := h.table("room").t.Session.Voice; got != (VoiceCounts{Missed: 1}) {
			t.Errorf("counted %+v", got)
		}
		time.Sleep(89 * time.Second)
		s := p.state()
		p.send("GAME_SPEAKING", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn})
		if got := p.state().Clock; p.count() == before || got == nil || got.Bank < 3500 {
			t.Errorf("the clock is %+v after asking for time", got)
		}
		// Asked too often, or for nothing, it is dropped without an answer.
		before = p.count()
		p.send("GAME_SPEAKING", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn})
		if p.count() != before || len(p.notes) != 0 {
			t.Errorf("answered %+v", p.notes)
		}
	})
}

func TestUnknownAndTooManyMessagesAreDropped(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		p := toAct(at)
		before := p.count()
		for _, s := range []string{
			``, `null`, `[]`, `{`, `{"type":"GAME_STATE","payload":{}}`, `{"type":"GAME_SPEAKING"}`, `{"type":"ROOM_CLOSED"}`,
			`{"type":"GAME_ACTION"}`, `{"type":"GAME_ACTION","payload":[]}`, `{"type":"GAME_ACTION","payload":{"hand":"1"}}`,
			`{"type":"GAME_SIT","payload":{"seat":1e99}}`,
		} {
			p.raw(s)
			synctest.Wait()
		}
		if p.count() != before || len(p.notes) != 0 {
			t.Errorf("answered %+v", p.notes)
		}
		time.Sleep(time.Second)
		for range 50 {
			p.send("GAME_SIT", map[string]any{"seat": 5})
		}
		if got := len(p.notes); got != 10 {
			t.Errorf("%d of 50 messages in one second were dealt with", got)
		}
		time.Sleep(time.Second)
		p.act(poker.Call)
		if p.state().Hand.Turn != 2 {
			t.Error("a second later they should be heard again")
		}
	})
}

func TestARestartMidHand(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		toAct(at).act(poker.Call)
		cards := at["asha"].state().Hand.Cards
		marks := map[string]string{}
		for name, p := range at {
			marks[name] = p.state().Mark
		}
		h.crash()
		for name, p := range at {
			if p.closeCode() != websocket.CloseServiceRestart {
				t.Errorf("%s was closed with %d", name, p.closeCode())
			}
		}
		time.Sleep(3 * time.Second)
		h.open()
		at["robin"] = h.join("robin", domain.RoleOwner, marks["robin"])
		at["asha"] = h.join("asha", domain.RoleMember, marks["asha"])
		if s := at["asha"].state(); s.Frozen == nil || !maps.Equal(s.Hand.Cards, cards) || s.Hand.Turn != 2 {
			t.Errorf("frozen %+v, cards %v, turn %d", s.Frozen, s.Hand.Cards, s.Hand.Turn)
		}
		at["mei"] = h.join("mei", domain.RoleMember, marks["mei"])
		if s := at["asha"].state(); s.Frozen != nil {
			t.Error("still waiting, and everyone is back")
		}
		toAct(at).act(poker.Call)
		if s := at["robin"].state(); s.Hand.Turn != 3 {
			t.Errorf("turn %d", s.Hand.Turn)
		}
	})
}

func TestAnOldCopyIsNoticed(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		for range 2 {
			toAct(at).act(poker.Fold)
		}
		time.Sleep(5 * time.Second)
		synctest.Wait()
		old := h.store.copyOf("room")
		toAct(at).act(poker.Raise, 300)
		toAct(at).act(poker.Call)
		mark, other := at["mei"].state().Mark, at["robin"].state().Hand.Number
		h.crash()
		h.store.tables["room"] = old

		h.open()
		p := h.join("mei", domain.RoleMember, mark)
		s := p.state()
		if s.Hand != nil || s.Cancelled != other {
			t.Fatalf("hand %+v, cancelled %d", s.Hand, s.Cancelled)
		}
		for _, x := range s.Session.Players {
			if x.Chips < 990 || x.Chips > 1015 {
				t.Errorf("%s has %d chips", x.Name, x.Chips)
			}
		}
		h.join("robin", domain.RoleOwner)
		h.join("asha", domain.RoleMember)
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if s := p.state(); s.Hand == nil || s.Hand.Number != 3 {
			t.Errorf("the next hand should be number 3: %+v", s.Hand)
		}
	})
	// A mark nobody signed, or for another table, changes nothing.
	inHouse(t, func(t *testing.T, h *house) {
		h.dealt("robin", "asha")
		h.crash()
		h.open()
		h.join("robin", domain.RoleOwner, NewMarks("guess").Sign(Position{"room", 1, 99}))
		p := h.join("asha", domain.RoleMember, h.marks.Sign(Position{"elsewhere", 9, 99}))
		if s := p.state(); s.Hand == nil || s.Hand.Number != 1 || s.Cancelled != 0 {
			t.Errorf("hand %+v, cancelled %d", s.Hand, s.Cancelled)
		}
	})
}

// Redis can come back with a copy from up to a minute before it lost power. What Postgres
// knows to have happened since isn't played again, whether or not a page remembers it.
func TestAnOldCopyAndANewerHandInPostgres(t *testing.T) {
	for _, tt := range []struct {
		name   string
		marked bool
	}{{"and a page that saw it", true}, {"and everybody reloaded", false}} {
		t.Run(tt.name, func(t *testing.T) {
			inHouse(t, func(t *testing.T, h *house) {
				at := h.dealt("robin", "asha")
				old := h.store.copyOf("room")
				toAct(at).act(poker.Raise, 300)
				toAct(at).act(poker.Call)
				for at["robin"].state().Hand.Stage != poker.Over {
					if p := toAct(at); p != nil {
						p.act(poker.Check)
					} else {
						time.Sleep(time.Second)
						synctest.Wait()
					}
				}
				var mark string
				if tt.marked {
					mark = at["asha"].state().Mark
				}
				k := h.history.newest(1)
				h.crash()
				h.store.tables["room"] = old
				h.history.kept["room"] = k

				h.open()
				h.join("asha", domain.RoleMember, mark)
				p := h.join("robin", domain.RoleOwner)
				s := p.state()
				if s.Session.Hands != 1 || s.Cancelled != 0 || s.Hand != nil {
					t.Fatalf("session %+v, cancelled %d, hand %+v", s.Session, s.Cancelled, s.Hand)
				}
				for _, p := range s.Session.Players {
					if p.Chips != k.Session.Players[p.User].Chips {
						t.Errorf("%s has %d chips", p.Name, p.Chips)
					}
				}
				time.Sleep(10 * time.Second)
				synctest.Wait()
				if s := p.state(); s.Hand == nil || s.Hand.Number != 2 {
					t.Errorf("the next hand should be number 2: %+v", s.Hand)
				}
			})
		})
	}
}

func TestAnOldCopyOfASessionThatEnded(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		toAct(at).act(poker.Fold)
		old := h.store.copyOf("room")
		k := h.history.newest(1)
		k.Ended, k.Session, k.Seats = k.Session.ID, nil, nil
		h.crash()
		h.store.tables["room"] = old
		h.history.kept["room"] = k

		h.open()
		if s := h.join("robin", domain.RoleOwner).state(); s.Session != nil || s.Running {
			t.Errorf("the session goes on: %+v", s.Session)
		}
	})
}

// A copy that can't be compared with Postgres isn't played from.
func TestACopyNobodyCanCheck(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		h.dealt("robin", "asha")
		h.crash()
		h.Floor = NewFloor(Deps{Store: h.store, History: h.history, Members: h.members, Marks: h.marks})
		h.history.fail(errors.New("down"))
		if p := h.join("robin", domain.RoleOwner); p.closeCode() != websocket.CloseTryAgainLater {
			t.Errorf("closed with %d", p.closeCode())
		}
		h.history.fail(nil)
		if s := h.join("robin", domain.RoleOwner).state(); s.Hand == nil || s.Hand.Number != 1 {
			t.Errorf("the hand is gone: %+v", s.Hand)
		}
	})
}

func TestAMissingCopyComesBackFromPostgres(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		h.crash()
		h.members.set("robin", domain.RoleOwner)
		h.members.set("asha", domain.RoleMember)
		s := Defaults()
		s.Small = 25
		h.history.kept["room"] = &Kept{
			Name: "Friday poker", Settings: s, Number: 7, Seats: map[string]int{"robin": 2, "asha": 4},
			Session: &Session{ID: "one", Hands: 7, Players: map[string]*Player{
				"robin": {Name: "Robin", Taken: 1000, Chips: 400, Hands: 7},
				"asha":  {Name: "Asha", Taken: 1000, Chips: 1500, Hands: 7},
				"mei":   {Name: "Mei", Taken: 1000, Chips: 1100, Hands: 3},
			}},
		}
		h.open()
		p := h.join("robin", domain.RoleOwner, h.marks.Sign(Position{"room", 8, 200}))
		got := p.state()
		if got.Cancelled != 8 || got.Seats[2] == nil || got.Seats[2].Chips != 400 || got.Seats[4].Chips != 1500 || got.Session.Hands != 7 {
			t.Fatalf("%+v", got)
		}
		h.join("asha", domain.RoleMember)
		time.Sleep(6 * time.Second)
		synctest.Wait()
		if got := p.state(); got.Hand == nil || got.Hand.Number != 9 || got.Hand.Stakes.Big != 50 {
			t.Errorf("hand %+v", got.Hand)
		}
	})
}

// The room was deleted while the program was down, so nobody told it.
func TestTheCopyOfADeletedRoomGoes(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		h.dealt("robin", "asha")
		h.crash()
		h.history.fail(ErrRoomGone)
		h.Floor = NewFloor(Deps{Store: h.store, History: h.history, Members: h.members, Marks: h.marks})
		h.join("robin", domain.RoleOwner)
		if h.store.copyOf("room") != nil {
			t.Error("the copy is still there")
		}
	})
}

// table is for reaching into a running table.
func (h *house) table(room string) *running {
	h.mu.Lock()
	defer h.mu.Unlock()
	return h.tables[room]
}

func TestAFaultStaysAtItsTable(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		toAct(at).act(poker.Call)
		before := at["robin"].state()
		fault := func() {
			h.table("room").do(func(time.Time) bool {
				h.table("room").t.Number = 77 // half a change
				panic("a fault")
			})
			synctest.Wait()
		}
		fault()
		s := at["robin"].state()
		if s.Hand == nil || s.Hand.Number != 1 || s.Hand.Turn != before.Hand.Turn || s.Frozen != nil || !s.Seats[1].Here {
			t.Fatalf("not back where it was: %+v", s)
		}
		toAct(at).act(poker.Call)
		if s := at["robin"].state(); s.Hand.Turn != 3 {
			t.Errorf("play doesn't go on: turn %d", s.Hand.Turn)
		}
		fault()
		if s := at["robin"].state(); s.Hand != nil || s.Cancelled != 1 {
			t.Errorf("the second fault in a hand should cancel it: %+v", s.Hand)
		}
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if s := at["robin"].state(); s.Hand == nil || s.Hand.Number != 2 {
			t.Errorf("no new hand: %+v", s.Hand)
		}
		fault()
		if s := at["robin"].state(); s.Hand == nil {
			t.Error("the first fault in another hand cancelled it")
		}
	})
}

func TestATableThatKeepsFailingIsGivenUp(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		for range 3 {
			if r := h.table("room"); r != nil {
				r.do(func(time.Time) bool { panic("a fault") })
			}
			synctest.Wait()
		}
		if h.table("room") != nil || at["robin"].closeCode() == 0 || h.store.copyOf("room") != nil {
			t.Error("it is still there")
		}
	})
}

// Somebody can be on their way in just as a table is given up.
func TestNobodyIsLeftAtATableThatIsGone(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		r, release := h.table("room"), make(chan struct{})
		r.do(func(time.Time) bool { <-release; return false })
		for range 3 {
			r.do(func(time.Time) bool { panic("a fault") })
		}
		late := h.join("mei", domain.RoleMember)
		close(release)
		synctest.Wait()
		if at["robin"].closeCode() == 0 || late.closeCode() == 0 {
			t.Errorf("robin's connection closed with %d, mei's with %d", at["robin"].closeCode(), late.closeCode())
		}
	})
}

func TestKicksRolesAndADeletedRoom(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei", "tom")
		h.members.set("mei", "")
		h.members.set("tom", domain.RoleGuest)
		h.LookAgain("room")
		synctest.Wait()
		s := at["robin"].state()
		if at["mei"].closeCode() != CloseRemoved || s.Seats[2].Here || !s.Hand.Players[2].Folded || at["tom"].state().Me.Role != domain.RoleGuest {
			t.Errorf("mei closed with %d, seat %+v, tom %+v", at["mei"].closeCode(), s.Seats[2], at["tom"].state().Me)
		}
		h.LookAgain("nowhere") // which is fine

		h.members.delete()
		h.LookAgain("room")
		synctest.Wait()
		if at["robin"].closeCode() != CloseRoomGone || h.table("room") != nil || h.store.copyOf("room") != nil {
			t.Errorf("closed with %d, copy %s", at["robin"].closeCode(), h.store.copyOf("room"))
		}
	})
	// Without being told, a change is noticed before the next hand.
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		h.members.set("mei", "")
		for range 2 {
			toAct(at).act(poker.Fold)
		}
		time.Sleep(5 * time.Second)
		synctest.Wait()
		if s := at["robin"].state(); len(s.Hand.Players) != 2 || at["mei"].closeCode() != CloseRemoved {
			t.Errorf("%d players, mei closed with %d", len(s.Hand.Players), at["mei"].closeCode())
		}
	})
}

func TestAnUnusedTableIsPutAway(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha")
		toAct(at).act(poker.Fold)
		at["robin"].leave()
		at["asha"].leave()
		time.Sleep(12 * time.Minute)
		synctest.Wait()
		if h.table("room") != nil || h.store.copyOf("room") != nil {
			t.Error("still there after everybody has gone")
		}
		if r := h.history.records[len(h.history.records)-1]; r.Session.Ended.IsZero() {
			t.Error("the session has no end")
		}
		// And it opens again like new.
		if s := h.join("robin", domain.RoleOwner).state(); s.Session != nil || s.Seats[0] != nil {
			t.Errorf("%+v", s)
		}
	})
}

func TestChangingSettingsAtARunningTable(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("robin", "asha", "mei")
		s := Defaults()
		s.Small = 10
		if err := h.Change(t.Context(), "room", s); err != nil {
			t.Fatal(err)
		}
		synctest.Wait()
		if got := at["asha"].state(); got.Next == nil || got.Next.Small != 10 || got.Settings.Small != 5 {
			t.Errorf("next %+v", got.Next)
		}
		s.Seats = 2
		var r *Refusal
		if err := h.Change(t.Context(), "room", s); !errors.As(err, &r) {
			t.Errorf("took away somebody's seat: %v", err)
		}
		if err := h.Change(t.Context(), "nowhere", s); err != nil {
			t.Errorf("a table nobody has open: %v", err)
		}
		sums := h.Summaries()
		if got := sums["room"]; len(got.Players) != 3 || got.Hand != 1 || !got.Playing || got.Settings.Small != 5 {
			t.Errorf("summary %+v", got)
		}
	})
}

func TestNobodyGetsInWhileStorageIsGone(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		h.store.fail(errors.New("down"), 0)
		p := h.join("robin", domain.RoleOwner)
		if p.closeCode() != websocket.CloseTryAgainLater || h.table("room") != nil {
			t.Errorf("closed with %d", p.closeCode())
		}
		h.store.fail(nil, 0)
		if s := h.join("robin", domain.RoleOwner).state(); s.Name != "Friday poker" {
			t.Errorf("%+v", s)
		}
	})
}

func TestManyTablesAtOnce(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		stuck := h.join("robin", domain.RoleOwner)
		release := make(chan struct{})
		h.table("room").do(func(time.Time) bool { <-release; return false })
		// One table hanging doesn't keep the list, or another table, from anybody.
		_ = h.Summaries()
		p := &page{t: t, name: "asha", in: make(chan []byte), closed: make(chan struct{}), deadline: time.NewTimer(time.Hour)}
		h.members.set("asha", domain.RoleMember)
		go h.Serve(t.Context(), "other", NewConn(p, Person{ID: "asha", Name: "asha"}, domain.RoleMember))
		synctest.Wait()
		if s := p.state(); s.ID != "other" {
			t.Errorf("%+v", s)
		}
		close(release)
		_ = p.Close()
		_ = stuck.Close()
	})
}

// Somebody can be kicked after the door has checked that they are a member and before
// the table knows they are there, so nobody would tell the table about it.
func TestKickedOnTheWayIn(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		h.join("ana", domain.RoleOwner)
		p := &page{t: t, name: "ben", in: make(chan []byte), closed: make(chan struct{})}
		p.deadline = time.NewTimer(time.Hour)
		go h.Serve(t.Context(), "room", NewConn(p, Person{ID: "ben", Name: "ben"}, domain.RoleMember))
		go p.beat()
		synctest.Wait()
		p.mu.Lock()
		defer p.mu.Unlock()
		if p.code != CloseRemoved {
			t.Errorf("closed with %d, want %d", p.code, CloseRemoved)
		}
	})
}
