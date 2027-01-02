package game

import (
	"cmp"
	"maps"
	"math/rand/v2"
	"slices"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
)

const (
	grace     = time.Second // a move may still be on its way when the clock runs out
	quickTurn = time.Second // for somebody who has let the clock run out twice

	// speakingTime is for finishing a command when the clock runs out in the middle of it.
	// Pages ask for it in the last second; nearLimit has room for a slow connection.
	speakingTime = 3 * time.Second
	nearLimit    = 3 * time.Second
	streetPause  = time.Second // so that the last move of a round can be seen
	runoutPause  = 1500 * time.Millisecond
	seatHeld     = 30 * time.Second // for whoever is next on the waiting list
	seatKept     = 10 * time.Minute // for somebody who is gone
	emptyFor     = 10 * time.Minute // until the session ends
)

// Person is somebody at the table, sitting or watching.
type Person struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Avatar string `json:"avatar,omitempty"`
}

// visitor is somebody connected right now.
type visitor struct {
	Person
	role  domain.Role
	conns int // browser tabs
}

// Seat is a place somebody has taken.
type Seat struct {
	Person
	Since    time.Time `json:"since"`
	Out      bool      `json:"out"`      // isn't dealt in
	Owes     bool      `json:"owes"`     // the big blind has passed them: they pay one, or wait for it
	Posts    bool      `json:"posts"`    // they would rather pay
	Leaving  bool      `json:"leaving"`  // gets up once the hand is over
	TopUp    bool      `json:"top_up"`   // gets chips once the hand is over
	Timeouts int       `json:"timeouts"` // in a row
	Away     time.Time `json:"away"`     // since when nobody has answered for them, or zero
}

// Waiter is somebody on the waiting list. A free seat is held for the first for a while.
type Waiter struct {
	Person
	Seat  int       `json:"seat"` // or AnySeat while there is none
	Until time.Time `json:"until"`
}

// Ask is somebody waiting for the host to let them sit.
type Ask struct {
	Person
	Seat  int  `json:"seat"`
	Posts bool `json:"posts"`
}

// Player is what somebody has in this session, sitting or not. Leaving and coming back
// changes none of it, so nobody can lock in a win and start small again.
type Player struct {
	Name  string        `json:"name"`
	Taken int           `json:"taken"` // every chip they were given
	Chips int           `json:"chips"` // as of the last finished hand
	Hands int           `json:"hands"`
	Bank  time.Duration `json:"bank"`
}

// Session is one sitting: from the first hand until everyone has gone or the host ends it.
type Session struct {
	ID      string             `json:"id"`
	Started time.Time          `json:"started"`
	Ended   time.Time          `json:"ended"`
	Hands   int                `json:"hands"`
	Players map[string]*Player `json:"players"` // by user ID
	Voice   VoiceCounts        `json:"voice"`
}

// VoiceCounts is how well voice commands work, without who said what. A page counts them
// and tells the table: nobody else hears what was said.
type VoiceCounts struct {
	Understood int `json:"understood"`
	Cancelled  int `json:"cancelled"` // or corrected, before it was a move
	Missed     int `json:"missed"`
}

// Table is one poker table. Nothing in it reads a clock or a network: every change says
// when it happened, and Advance does whatever was due by then. It is not safe for more
// than one goroutine.
//
// Chips move only when a hand ends. Until then a player's are as they were before it, so
// a hand can be cancelled by forgetting it.
type Table struct {
	ID       string    `json:"id"` // of its room
	Name     string    `json:"name"`
	Settings Settings  `json:"settings"`
	Next     *Settings `json:"next,omitempty"` // from the next hand on
	Running  bool      `json:"running"`        // hands follow each other
	Ending   bool      `json:"ending"`         // the session ends with this hand
	Closed   bool      `json:"closed"`         // the room is gone

	Session *Session `json:"session,omitempty"`
	Last    *Session `json:"last,omitempty"` // the one before, for its result

	Seats    []*Seat  `json:"seats"` // nil where nobody sits
	Queue    []Waiter `json:"queue"`
	Asking   []Ask    `json:"asking"`
	Approved []string `json:"approved"`

	Hand        *Hand            `json:"hand,omitempty"` // stays after it is over, until the next
	Dealt       map[int]Person   `json:"dealt"`          // who is in it, by seat: somebody else may have the seat by the time it is over
	Number      int              `json:"number"`         // of the hand, never used twice
	Turn        int              `json:"turn"`           // counts decisions, so that an answer can say which it is for
	Cancelled   int              `json:"cancelled"`      // the last hand, if it never happened
	Positions   *poker.Positions `json:"positions,omitempty"`
	HandStarted time.Time        `json:"hand_started"`
	HandEnded   time.Time        `json:"hand_ended"`

	// What is being waited for, and zero when it isn't.
	TurnEnds time.Time `json:"turn_ends"` // after which the time bank runs
	Talking  bool      `json:"talking"`   // and they have speakingTime more, once for each decision
	StreetAt time.Time `json:"street_at"`
	SettleAt time.Time `json:"settle_at"` // the result has been up long enough
	NextHand time.Time `json:"next_hand"`
	Empty    time.Time `json:"empty"` // since when no player has been connected

	Records  []Record `json:"records"`  // not yet in Postgres
	Recorded int      `json:"recorded"` // how many there have been

	// A table that was just loaded stands still, since stopped, until the players who were
	// there are back or there has been time enough for that.
	Awaited       []string `json:"awaited,omitempty"`
	stopped, back time.Time

	people map[string]*visitor
	source rand.Source
}

// Hand is a poker hand that is saved with its hidden cards. It must never be part of
// anything sent to a browser: see View.
type Hand struct{ poker.Hand }

func (h Hand) MarshalJSON() ([]byte, error) { return h.Save() }

func (h *Hand) UnmarshalJSON(b []byte) (err error) {
	h.Hand, err = poker.Load(b)
	return err
}

// NewTable is an empty table.
func NewTable(id, name string, s Settings) *Table {
	return &Table{
		ID: id, Name: name, Settings: s, Seats: make([]*Seat, s.Seats),
		people: map[string]*visitor{}, source: poker.Secure(),
	}
}

// playing says whether a hand is being played, rather than over or not there.
func (t *Table) playing() bool { return t.Hand != nil && t.Hand.Stage != poker.Over }

// finished is the number of the last hand that is over.
func (t *Table) finished() int {
	if t.playing() {
		return t.Number - 1
	}
	return t.Number
}

func (t *Table) frozen() bool { return !t.stopped.IsZero() }

// clock is the time at the table, which stands still while the table does.
func (t *Table) clock(now time.Time) time.Time {
	if t.frozen() {
		return t.stopped
	}
	return now
}

func (t *Table) seatOf(user string) int {
	return slices.IndexFunc(t.Seats, func(s *Seat) bool { return s != nil && s.ID == user })
}

// inHand says whether somebody was dealt into the hand being played.
func (t *Table) inHand(user string) bool {
	at := t.seatOf(user)
	return at >= 0 && t.playing() && slices.ContainsFunc(t.Hand.Players, func(p poker.Player) bool { return p.Seat == at })
}

// dealtSeat is the seat somebody was dealt into the last hand in, or Nobody.
func (t *Table) dealtSeat(user string) int {
	for seat, p := range t.Dealt {
		if p.ID == user {
			return seat
		}
	}
	return poker.Nobody
}

// stack is the chips somebody has in front of them right now.
func (t *Table) stack(user string) int {
	if at := t.seatOf(user); at >= 0 && t.playing() {
		for _, p := range t.Hand.Players {
			if p.Seat == at {
				return p.Stack
			}
		}
	}
	if t.Session == nil || t.Session.Players[user] == nil {
		return 0
	}
	return t.Session.Players[user].Chips
}

// Arrive is somebody connecting, in one more tab.
func (t *Table) Arrive(p Person, role domain.Role, now time.Time) {
	now = t.clock(now)
	v := t.people[p.ID]
	if v == nil {
		v = &visitor{}
		t.people[p.ID] = v
	}
	v.Person, v.role = p, role
	v.conns++
	if at := t.seatOf(p.ID); at >= 0 {
		t.Seats[at].Person = p
	}
	t.touch(p.ID, now)
}

// Depart is one tab of somebody's closing, or losing its connection.
func (t *Table) Depart(user string, now time.Time) {
	v := t.people[user]
	if v == nil {
		return
	}
	if v.conns--; v.conns > 0 {
		return
	}
	delete(t.people, user)
	if at := t.seatOf(user); at >= 0 && t.Seats[at].Away.IsZero() {
		t.Seats[at].Away = t.clock(now)
	}
}

// touch is somebody doing anything at all, which shows that they are there.
func (t *Table) touch(user string, now time.Time) {
	at := t.seatOf(user)
	if at < 0 || t.people[user] == nil {
		return
	}
	s := t.Seats[at]
	hurried := s.Timeouts >= 2
	s.Timeouts, s.Away = 0, time.Time{}
	if hurried && t.playing() && t.Hand.Turn == at {
		t.TurnEnds = now.Add(seconds(t.Settings.Act))
	}
}

// SetRole says what somebody's role in the room is now, and returns whether that changes
// anything. A guest can't play, but finishes the hand they are in.
func (t *Table) SetRole(user string, role domain.Role) bool {
	changed := false
	if v := t.people[user]; v != nil && v.role != role {
		v.role, changed = role, true
	}
	if role != domain.RoleGuest {
		return changed
	}
	changed = t.unqueue(user) || changed
	changed = t.unask(user) || changed
	if at := t.seatOf(user); at >= 0 && !t.Seats[at].Leaving {
		changed = true
		if t.inHand(user) {
			t.Seats[at].Leaving = true
		} else {
			t.Seats[at] = nil
		}
	}
	return changed
}

// everybody is everyone who has anything to do with the table, by user ID.
func (t *Table) everybody() []string {
	ids := slices.Collect(maps.Keys(t.people))
	for _, s := range t.Seats {
		if s != nil {
			ids = append(ids, s.ID)
		}
	}
	for _, w := range t.Queue {
		ids = append(ids, w.ID)
	}
	for _, a := range t.Asking {
		ids = append(ids, a.ID)
	}
	slices.Sort(ids)
	return slices.Compact(ids)
}

func (t *Table) position() Position { return Position{Table: t.ID, Hand: t.Number, Turn: t.Turn} }

// Remove is somebody no longer being a member of the room. They fold.
func (t *Table) Remove(user string, now time.Time) {
	now = t.clock(now)
	delete(t.people, user)
	t.unqueue(user)
	t.unask(user)
	t.Approved = slices.DeleteFunc(t.Approved, func(id string) bool { return id == user })
	if at := t.seatOf(user); at >= 0 {
		if t.Seats[at].Away.IsZero() {
			t.Seats[at].Away = now
		}
		t.leave(at, now)
	}
}

// Close is the room being deleted. The hand being played never happened.
func (t *Table) Close(now time.Time) {
	now = t.clock(now)
	t.Cancel(now)
	if t.Session != nil {
		t.endSession(now)
	}
	t.Closed = true
	t.Seats, t.Queue, t.Asking = make([]*Seat, len(t.Seats)), nil, nil
}

func runsTables(r domain.Role) bool { return r == domain.RoleOwner || r == domain.RoleModerator }

// hosts says whether somebody runs this table, and if not, whether they keep it going
// while everybody who does is away: that is whoever has been sitting longest.
func (t *Table) hosts(user string) (runs, standsIn bool) {
	v := t.people[user]
	if v == nil {
		return false, false
	}
	if runsTables(v.role) {
		return true, false
	}
	for _, v := range t.people {
		if runsTables(v.role) {
			return false, false
		}
	}
	var longest *Seat
	for _, s := range t.Seats {
		if s != nil && t.people[s.ID] != nil && (longest == nil || s.Since.Before(longest.Since)) {
			longest = s
		}
	}
	return false, longest != nil && longest.ID == user
}

// HostCommand is what a host tells the table to do: start, pause, end, or approve,
// decline or stand somebody.
type HostCommand struct {
	Do   string `json:"do"`
	User string `json:"user"`
}

// Host does what a host asks for. Pausing and ending wait for the hand to finish.
func (t *Table) Host(user string, c HostCommand, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	runs, standsIn := t.hosts(user)
	switch c.Do {
	case "start", "pause", "approve", "decline":
		runs = runs || standsIn
	case "end", "stand":
	default:
		return refuse("host", "A host can’t do that.")
	}
	if !runs {
		return refuse("host", "Only the host can do that.")
	}

	switch c.Do {
	case "start":
		if t.ready() < 2 {
			return refuse("players", "Two players have to be sitting here first.")
		}
		t.Running, t.Ending, t.NextHand = true, false, now
	case "pause":
		t.Running = false
	case "end":
		switch {
		case t.Session == nil:
			return refuse("session", "There’s no session to end.")
		case t.playing() || !t.SettleAt.IsZero():
			t.Ending = true
		default:
			t.endSession(now)
		}
	case "approve", "decline":
		i := slices.IndexFunc(t.Asking, func(a Ask) bool { return a.ID == c.User })
		if i < 0 {
			return refuse("person", "They aren’t asking for a seat any more.")
		}
		ask := t.Asking[i]
		t.unask(c.User)
		if c.Do == "decline" {
			return nil
		}
		t.Approved = append(t.Approved, c.User)
		if ask.Seat >= len(t.Seats) || ask.Seat != AnySeat && (t.Seats[ask.Seat] != nil || t.holder(ask.Seat) != nil) {
			ask.Seat = AnySeat
		}
		return t.take(ask.Person, ask.Seat, ask.Posts, now)
	case "stand":
		at := t.seatOf(c.User)
		if at < 0 {
			return refuse("person", "They aren’t sitting here.")
		}
		t.leave(at, now)
	}
	return nil
}

// Change gives the table other settings, from the next hand on.
func (t *Table) Change(s Settings) error {
	if err := s.Check(); err != nil {
		return err
	}
	for i := s.Seats; i < len(t.Seats); i++ {
		if t.Seats[i] != nil {
			return refuse("seat", "Somebody is sitting in seat %d.", i+1)
		}
	}
	if s == t.Settings {
		t.Next = nil
	} else if t.playing() || !t.SettleAt.IsZero() {
		t.Next = &s
	} else {
		t.apply(s)
	}
	return nil
}

func (t *Table) apply(s Settings) {
	for i := s.Seats; i < len(t.Seats); i++ {
		if t.Seats[i] != nil { // since the change was made
			s.Seats = i + 1
		}
	}
	if s.Seats != len(t.Seats) {
		// Who the blind passes changes with the seats, so the button starts again.
		seats := make([]*Seat, s.Seats)
		copy(seats, t.Seats)
		t.Seats, t.Positions = seats, nil
		for i := range t.Queue {
			if t.Queue[i].Seat >= s.Seats {
				t.Queue[i].Seat = AnySeat
			}
		}
	}
	t.Settings, t.Next = s, nil
}

// Advance does everything that is due by now, and says whether that was anything. It is
// needed after every change too, since that may be what something was waiting for.
func (t *Table) Advance(now time.Time) bool {
	next := t.NextHand
	any := false
	for t.step(now) {
		any = true
	}
	return any || !next.Equal(t.NextHand)
}

// step does one thing that is due, and says whether there was one.
func (t *Table) step(now time.Time) bool {
	due := func(at time.Time) bool { return !at.IsZero() && !now.Before(at) }
	switch {
	case t.Closed:
		return false
	case t.frozen():
		if !due(t.back) && !t.everyoneIsBack() {
			return false
		}
		t.thaw(now)
		return true
	case t.playing() && t.Hand.Stage == poker.Betting && due(t.turnDeadline()):
		t.timeUp(now)
		return true
	case t.playing() && t.Hand.Stage == poker.Dealing && due(t.StreetAt):
		t.moved(t.Hand.Next(), now)
		return true
	case due(t.SettleAt):
		t.settle(now)
		return true
	}

	for i, s := range t.Seats {
		if s != nil && !s.Leaving && !s.Away.IsZero() && due(s.Away.Add(seatKept)) {
			t.leave(i, now)
			return true
		}
	}
	if t.offerSeats(now) {
		return true
	}

	if t.Session == nil || t.playing() || t.anybodyHere() {
		t.Empty = time.Time{}
	} else if t.Empty.IsZero() {
		t.Empty = now
	} else if due(t.Empty.Add(emptyFor)) {
		t.endSession(now)
		return true
	}

	if !t.Running || t.playing() || !t.SettleAt.IsZero() || t.ready() < 2 {
		t.NextHand = time.Time{}
	} else if t.NextHand.IsZero() {
		t.NextHand = now.Add(seconds(t.Settings.Pause))
	} else if due(t.NextHand) {
		t.deal(now)
		return true
	}
	return false
}

// Wake is when Advance next has something to do, or zero if only a person can change
// anything.
func (t *Table) Wake() time.Time {
	var next time.Time
	add := func(at time.Time, after time.Duration) {
		if at.IsZero() {
			return
		}
		if at = at.Add(after); next.IsZero() || at.Before(next) {
			next = at
		}
	}
	switch {
	case t.Closed:
		return next
	case t.frozen():
		return t.back
	case t.playing() && t.Hand.Stage == poker.Betting:
		add(t.turnDeadline(), 0)
	case t.playing():
		add(t.StreetAt, 0)
	default:
		add(t.SettleAt, 0)
		add(t.NextHand, 0)
		add(t.Empty, emptyFor)
	}
	for _, s := range t.Seats {
		if s != nil && !s.Leaving {
			add(s.Away, seatKept)
		}
	}
	for _, w := range t.Queue {
		if w.Seat != AnySeat {
			add(w.Until, 0)
		}
	}
	return next
}

// anybodyHere says whether somebody who is sitting is connected.
func (t *Table) anybodyHere() bool {
	return slices.ContainsFunc(t.Seats, func(s *Seat) bool { return s != nil && t.people[s.ID] != nil })
}

func newSession(now time.Time) *Session {
	return &Session{ID: uuid.NewString(), Started: now, Players: map[string]*Player{}}
}

// endSession writes down how everyone did. Whoever is sitting stays, and gets new chips
// if another session starts.
func (t *Table) endSession(now time.Time) {
	t.Session.Ended = now
	if t.Session.Hands > 0 {
		t.record(nil)
	}
	t.Last, t.Session = t.Session, nil
	t.Hand, t.Positions, t.Approved = nil, nil, nil
	t.Running, t.Ending = false, false
	t.SettleAt, t.NextHand, t.Empty = time.Time{}, time.Time{}, time.Time{}
	for _, s := range t.Seats {
		if s != nil {
			s.Owes, s.Posts, s.TopUp = false, false, false
		}
	}
	if t.Next != nil {
		t.apply(*t.Next)
	}
}

// Record is something for Postgres to keep: a session as it stands, and usually the hand
// that was just finished.
type Record struct {
	ID      int           `json:"id"` // counts up at a table
	Session SessionRecord `json:"session"`
	Hand    *HandRecord   `json:"hand,omitempty"`
}

// SessionRecord is a session as it stood when it was written down.
type SessionRecord struct {
	ID      string         `json:"id"`
	Room    string         `json:"room"`
	Name    string         `json:"name"`
	Hands   int            `json:"hands"`
	Started time.Time      `json:"started"`
	Ended   time.Time      `json:"ended"`
	Players []PlayerRecord `json:"players"`
	Voice   VoiceCounts    `json:"voice"`
}

// PlayerRecord is how one player stands.
type PlayerRecord struct {
	User  string `json:"user"`
	Name  string `json:"name"`
	Seat  int    `json:"seat"` // or AnySeat once they have got up
	Taken int    `json:"taken"`
	Chips int    `json:"chips"`
	Hands int    `json:"hands"`
}

// HandRecord is a finished hand.
type HandRecord struct {
	Number  int             `json:"number"`
	Stakes  poker.Stakes    `json:"stakes"`
	Button  int             `json:"button"`
	Board   []poker.Card    `json:"board"`
	Pots    []poker.Pot     `json:"pots"`
	Moves   []poker.Move    `json:"moves"`
	Started time.Time       `json:"started"`
	Ended   time.Time       `json:"ended"`
	Players []HandPlayerRow `json:"players"`
}

// HandPlayerRow is somebody's part in a hand. The cards are for them alone unless shown.
type HandPlayerRow struct {
	Seat   int           `json:"seat"`
	User   string        `json:"user"`
	Name   string        `json:"name"`
	Cards  [2]poker.Card `json:"cards"`
	Shown  bool          `json:"shown"`
	Before int           `json:"before"`
	After  int           `json:"after"`
}

func (t *Table) sessionRecord() SessionRecord {
	return SessionRecord{
		ID: t.Session.ID, Room: t.ID, Name: t.Name, Hands: t.Session.Hands,
		Started: t.Session.Started, Ended: t.Session.Ended, Players: t.playerRecords(t.Session),
		Voice: t.Session.Voice,
	}
}

func (t *Table) playerRecords(s *Session) []PlayerRecord {
	records := []PlayerRecord{}
	for id, p := range s.Players {
		records = append(records, PlayerRecord{User: id, Name: p.Name, Seat: t.seatOf(id), Taken: p.Taken, Chips: p.Chips, Hands: p.Hands})
	}
	slices.SortFunc(records, func(a, b PlayerRecord) int { return cmp.Compare(a.User, b.User) })
	return records
}

// recordHand writes down the hand that is over. Done again after somebody shows their
// cards, it replaces what was written before.
func (t *Table) recordHand() {
	h := t.Hand
	r := &HandRecord{
		Number: t.Number, Stakes: h.Stakes, Button: h.Button, Board: h.Board, Pots: h.Result.Pots, Moves: h.Moves,
		Started: t.HandStarted, Ended: t.HandEnded,
	}
	for _, p := range h.Players {
		who := t.Dealt[p.Seat]
		r.Players = append(r.Players, HandPlayerRow{
			Seat: p.Seat, User: who.ID, Name: who.Name, Cards: h.Hole(p.Seat),
			Shown: slices.Contains(h.Result.Shown, p.Seat), Before: p.Start, After: p.Stack,
		})
	}
	t.record(r)
}

func (t *Table) record(h *HandRecord) {
	t.Recorded++
	t.Records = append(t.Records, Record{ID: t.Recorded, Session: t.sessionRecord(), Hand: h})
}

func seconds(n int) time.Duration { return time.Duration(n) * time.Second }
