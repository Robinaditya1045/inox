package game

import (
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"time"

	"github.com/inox/inox/backend/internal/game/poker"
)

// comeBack is how long a table that was restarted waits for the players who were there.
const comeBack = 30 * time.Second

// saveVersion changes when an older copy can no longer be read. Such a table goes on from
// its last finished hand, which is in Postgres.
const saveVersion = 1

type savedTable struct {
	Version int       `json:"v"`
	At      time.Time `json:"at"`
	Table   *Table    `json:"table"`
}

// Save writes down the whole table, hidden cards included: it is only for Redis.
func (t *Table) Save(now time.Time) ([]byte, error) {
	return json.Marshal(savedTable{saveVersion, t.clock(now), t})
}

// LoadTable brings a saved table back. Nobody is connected to it yet, so its time stands
// still until everyone who was there is back, or for 30 seconds. The time in between,
// however long, is taken from nobody.
func LoadTable(b []byte, now time.Time) (*Table, error) {
	var s savedTable
	if err := json.Unmarshal(b, &s); err != nil {
		return nil, err
	}
	if s.Version != saveVersion || s.Table == nil {
		return nil, fmt.Errorf("a saved table of version %d", s.Version)
	}
	t := s.Table
	if err := t.check(); err != nil {
		return nil, err
	}
	t.people, t.source = map[string]*visitor{}, poker.Secure()
	t.stopped, t.back = s.At, now.Add(comeBack)
	for _, seat := range t.Seats {
		if seat != nil && seat.Away.IsZero() {
			seat.Away = t.stopped
			t.Awaited = append(t.Awaited, seat.ID)
		}
	}
	return t, nil
}

// Restore sets a table up from what Postgres knows. Like a loaded one it waits for whoever
// was sitting there, and nobody's time bank was kept, so that is full again.
func Restore(id string, k *Kept, now time.Time) *Table {
	t := NewTable(id, k.Name, k.Settings)
	t.Number = k.Number
	if k.Session == nil {
		return t
	}
	t.Session, t.Running = k.Session, k.Session.Hands > 0
	for user, p := range t.Session.Players {
		p.Bank = seconds(t.Settings.Bank)
		if at, ok := k.Seats[user]; ok && at >= 0 && at < len(t.Seats) && t.Seats[at] == nil {
			t.Seats[at] = &Seat{Person: Person{ID: user, Name: p.Name}, Since: t.Session.Started, Away: now}
			t.Awaited = append(t.Awaited, user)
		}
	}
	t.stopped, t.back = now, now.Add(comeBack)
	return t
}

// check says whether a loaded table hangs together well enough to play on.
func (t *Table) check() error {
	if err := t.Settings.Check(); err != nil {
		return err
	}
	if len(t.Seats) != t.Settings.Seats {
		return fmt.Errorf("%d seats, and settings for %d", len(t.Seats), t.Settings.Seats)
	}
	if t.Session != nil {
		for _, s := range t.Seats {
			if s != nil && t.Session.Players[s.ID] == nil {
				return errors.New("somebody is sitting without chips of any kind")
			}
		}
	}
	if t.Hand == nil {
		return nil
	}
	for _, p := range t.Hand.Players {
		who, ok := t.Dealt[p.Seat]
		if !ok {
			return fmt.Errorf("nobody knows who seat %d was", p.Seat)
		}
		if t.playing() && (t.Session == nil || p.Seat >= len(t.Seats) || t.Seats[p.Seat] == nil || t.Seats[p.Seat].ID != who.ID) {
			return fmt.Errorf("seat %d is playing with nobody in it", p.Seat)
		}
	}
	return nil
}

func (t *Table) everyoneIsBack() bool {
	return !slices.ContainsFunc(t.Awaited, t.missing)
}

// missing says whether somebody is still sitting here but not connected.
func (t *Table) missing(user string) bool { return t.people[user] == nil && t.seatOf(user) >= 0 }

// thaw lets time go on, with everything as far off as it was.
func (t *Table) thaw(now time.Time) {
	stood := now.Sub(t.stopped)
	t.stopped, t.back, t.Awaited = time.Time{}, time.Time{}, nil
	times := []*time.Time{&t.TurnEnds, &t.StreetAt, &t.SettleAt, &t.NextHand, &t.Empty}
	for _, s := range t.Seats {
		if s != nil {
			times = append(times, &s.Away)
		}
	}
	for i := range t.Queue {
		times = append(times, &t.Queue[i].Until)
	}
	for _, at := range times {
		if !at.IsZero() {
			*at = at.Add(stood)
		}
	}
}

// Cancel makes the hand being played never have happened. Everyone has the chips they had
// before it, and the next comes after the usual pause.
func (t *Table) Cancel(now time.Time) {
	if !t.playing() {
		return
	}
	t.Hand, t.Dealt, t.Cancelled = nil, nil, t.Number
	for i, s := range t.Seats {
		if s == nil {
			continue
		}
		if p := t.Session.Players[s.ID]; s.TopUp && p.Chips < t.Settings.Start {
			t.topUp(p)
		}
		s.TopUp = false
		if s.Leaving {
			t.Seats[i] = nil
		}
	}
	t.SettleAt = t.clock(now).Add(seconds(t.Settings.Pause))
}
