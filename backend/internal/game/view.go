package game

import (
	"slices"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
)

// State is the whole table as one person may see it: what GAME_STATE carries. It is put
// together field by field and never made by marshalling a Table, so that something new and
// private in there can't end up in a browser by accident.
//
// Times are milliseconds left, because people's clocks differ.
type State struct {
	N        int       `json:"n"` // counts what this connection is sent
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Settings Settings  `json:"settings"`
	Next     *Settings `json:"next_settings"` // from the next hand on
	Running  bool      `json:"running"`
	Ending   bool      `json:"ending"`
	Waiting  string    `json:"waiting"` // why no hand is coming: "players", "host" or ""

	Session *Standings `json:"session"`
	Last    *Standings `json:"last_session"`

	Seats    []*SeatState  `json:"seats"` // null where nobody sits
	Queue    []WaiterState `json:"queue"`
	Asking   []AskState    `json:"asking"` // for whoever can let them sit
	Watching int           `json:"watching"`

	Hand      *HandState  `json:"hand"`
	Cancelled int         `json:"cancelled"` // the number of the hand that was, if it was the last one
	Clock     *ClockState `json:"clock"`
	NextHand  *int64      `json:"next_ms"`
	Frozen    *Frozen     `json:"frozen"`

	Me   MyState `json:"me"`
	Mark string  `json:"mark"`
}

// Standings is how everyone in a session is doing, as of its last finished hand.
type Standings struct {
	ID      string         `json:"id"`
	Hands   int            `json:"hands"`
	Players []PlayerRecord `json:"players"`
}

// SeatState is somebody sitting.
type SeatState struct {
	Person
	Chips   int  `json:"chips"`
	Here    bool `json:"here"` // connected
	Out     bool `json:"out"`
	Owes    bool `json:"owes"`
	Leaving bool `json:"leaving"`
	TopUp   bool `json:"top_up"`
}

// WaiterState is somebody on the waiting list, and the seat being held for them if any.
type WaiterState struct {
	Person
	Seat int   `json:"seat"`
	Left int64 `json:"left_ms"`
}

// AskState is somebody asking the host for a seat.
type AskState struct {
	Person
	Seat int `json:"seat"`
}

// HandState is a hand without the cards this person may not see.
type HandState struct {
	Number   int                   `json:"number"`
	Turn     int                   `json:"turn"`  // which decision is waited for, to say so in an answer
	Actor    int                   `json:"actor"` // the seat that has to decide, or -1
	Stakes   poker.Stakes          `json:"stakes"`
	Button   int                   `json:"button"`
	Players  []HandPlayer          `json:"players"`
	Street   poker.Street          `json:"street"`
	Stage    poker.Stage           `json:"stage"`
	Board    []poker.Card          `json:"board"`
	Bet      int                   `json:"bet"`
	FaceUp   bool                  `json:"face_up"`
	Pots     []poker.Pot           `json:"pots"`
	Returned *poker.Win            `json:"returned"`
	Shown    []int                 `json:"shown"` // once it is over
	Moves    []poker.Move          `json:"moves"`
	Cards    map[int][2]poker.Card `json:"cards"` // by seat
	Names    map[int]string        `json:"names"` // what those cards make
}

// HandPlayer is somebody who was dealt in, who may have left the seat since.
type HandPlayer struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Seat   int    `json:"seat"`
	Stack  int    `json:"stack"`
	Bet    int    `json:"bet"`
	In     int    `json:"in"`
	Folded bool   `json:"folded"`
}

// ClockState is the time of the player who has to decide. The bank runs once nothing is left.
type ClockState struct {
	Seat int   `json:"seat"`
	Left int64 `json:"left_ms"`
	Of   int64 `json:"of_ms"` // what Left began at
	Bank int64 `json:"bank_ms"`
}

// Frozen is a table that was just restarted, standing still until its players are back.
type Frozen struct {
	Left    int64    `json:"left_ms"`
	Missing []string `json:"missing"` // names
}

// MyState is what the person it is sent to is and may do.
type MyState struct {
	ID       string         `json:"id"`
	Seat     int            `json:"seat"` // or -1
	Role     domain.Role    `json:"role"`
	Host     bool           `json:"host"`      // runs the table
	StandsIn bool           `json:"stands_in"` // starts, pauses and approves while no host is here
	Asking   bool           `json:"asking"`    // for a seat
	Options  *poker.Options `json:"options"`   // on their turn
	CanShow  bool           `json:"can_show"`
	CanTopUp bool           `json:"can_top_up"`
}

// View is the table as somebody may see it.
func (t *Table) View(user string, now time.Time) State {
	real := now
	now = t.clock(now)
	s := State{
		ID: t.ID, Name: t.Name, Settings: t.Settings, Next: t.Next, Running: t.Running, Ending: t.Ending,
		Seats: make([]*SeatState, len(t.Seats)), Queue: []WaiterState{}, Asking: []AskState{},
		Session: t.standings(t.Session), Last: t.standings(t.Last), Cancelled: t.Cancelled,
		Me: t.me(user),
	}
	for i, seat := range t.Seats {
		if seat == nil {
			continue
		}
		chips := t.stack(seat.ID)
		if t.Session == nil {
			chips = t.Settings.Start
		}
		s.Seats[i] = &SeatState{
			Person: seat.Person, Chips: chips, Here: t.people[seat.ID] != nil,
			Out: seat.Out, Owes: seat.Owes, Leaving: seat.Leaving, TopUp: seat.TopUp,
		}
	}
	for id := range t.people {
		if t.seatOf(id) < 0 {
			s.Watching++
		}
	}
	for _, w := range t.Queue {
		state := WaiterState{Person: w.Person, Seat: w.Seat}
		if w.Seat != AnySeat {
			state.Left = left(w.Until, now)
		}
		s.Queue = append(s.Queue, state)
	}
	if s.Me.Host || s.Me.StandsIn {
		for _, a := range t.Asking {
			s.Asking = append(s.Asking, AskState{Person: a.Person, Seat: a.Seat})
		}
	}

	if t.frozen() {
		s.Frozen = &Frozen{Left: left(t.back, real), Missing: []string{}}
		for _, seat := range t.Seats {
			if seat != nil && t.missing(seat.ID) && slices.Contains(t.Awaited, seat.ID) {
				s.Frozen.Missing = append(s.Frozen.Missing, seat.Name)
			}
		}
	}
	if t.Hand != nil {
		s.Hand = t.handState(t.dealtSeat(user))
	}
	switch {
	case t.playing():
		if t.Hand.Stage == poker.Betting {
			s.Clock = t.clockState(now)
		}
	case !t.SettleAt.IsZero():
		if t.Running && !t.Ending && t.ready() >= 2 {
			s.NextHand = ptr(left(t.SettleAt, now))
		}
	case t.ready() < 2:
		s.Waiting = "players"
	case !t.Running:
		s.Waiting = "host"
	case !t.NextHand.IsZero():
		s.NextHand = ptr(left(t.NextHand, now))
	}
	return s
}

func (t *Table) me(user string) MyState {
	me := MyState{ID: user, Seat: t.seatOf(user)}
	if v := t.people[user]; v != nil {
		me.Role = v.role
	}
	me.Host, me.StandsIn = t.hosts(user)
	for _, a := range t.Asking {
		me.Asking = me.Asking || a.ID == user
	}
	if t.Hand != nil {
		if t.playing() && !t.frozen() && me.Seat >= 0 && t.Hand.Turn == me.Seat {
			me.Options = ptr(t.Hand.Options())
		}
		_, err := t.Hand.Show(t.dealtSeat(user))
		me.CanShow = err == nil
	}
	if me.Seat >= 0 && t.Session != nil && !t.Ending {
		me.CanTopUp = t.Settings.Rebuys && !t.Seats[me.Seat].TopUp && t.stack(user) < t.Settings.Start
	}
	return me
}

func (t *Table) handState(viewer int) *HandState {
	h := t.Hand
	s := &HandState{
		Number: t.Number, Turn: t.Turn, Actor: h.Turn, Stakes: h.Stakes, Button: h.Button, Street: h.Street, Stage: h.Stage,
		Board: h.Board, Bet: h.Bet, FaceUp: h.FaceUp, Returned: h.Returned, Moves: h.Moves,
		Cards: h.Seen(viewer), Names: map[int]string{}, Shown: []int{},
	}
	if h.Result == nil {
		s.Pots = h.Pots()
	} else {
		s.Pots, s.Shown = h.Result.Pots, append(s.Shown, h.Result.Shown...)
	}
	for _, p := range h.Players {
		who := t.Dealt[p.Seat]
		s.Players = append(s.Players, HandPlayer{ID: who.ID, Name: who.Name, Seat: p.Seat, Stack: p.Stack, Bet: p.Bet, In: p.In, Folded: p.Folded})
		if _, seen := s.Cards[p.Seat]; seen && !p.Folded {
			s.Names[p.Seat] = h.Name(p.Seat)
		}
	}
	return s
}

func (t *Table) clockState(now time.Time) *ClockState {
	c := &ClockState{Seat: t.Hand.Turn, Left: left(t.TurnEnds, now), Of: seconds(t.Settings.Act).Milliseconds()}
	s := t.Seats[t.Hand.Turn]
	if s.Timeouts >= 2 {
		c.Of = quickTurn.Milliseconds()
		return c
	}
	bank := t.Session.Players[s.ID].Bank + t.extra()
	if over := now.Sub(t.TurnEnds); over > 0 {
		bank = max(0, bank-over)
	}
	c.Bank = bank.Milliseconds()
	return c
}

func (t *Table) standings(s *Session) *Standings {
	if s == nil {
		return nil
	}
	return &Standings{ID: s.ID, Hands: s.Hands, Players: t.playerRecords(s)}
}

// left is how long until something, in milliseconds, and never less than nothing.
func left(until, now time.Time) int64 { return max(0, until.Sub(now).Milliseconds()) }

func ptr[T any](v T) *T { return &v }
