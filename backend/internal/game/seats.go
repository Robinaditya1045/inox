package game

import (
	"slices"
	"time"

	"github.com/inox/inox/backend/internal/domain"
)

// AnySeat asks for whichever seat is free, or for a place on the waiting list.
const AnySeat = -1

// Sit gives somebody a seat, puts them on the waiting list, or asks the host to let them
// sit. At a running table they either post a big blind to join the next hand, or wait for
// it to reach them.
func (t *Table) Sit(user string, seat int, post bool, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	v := t.people[user]
	switch {
	case v == nil:
		return refuse("here", "You aren’t at this table.")
	case v.role == domain.RoleGuest:
		return refuse("guest", "Guests can only watch.")
	case seat < AnySeat || seat >= len(t.Seats):
		return refuse("seat", "There’s no such seat.")
	case t.Session != nil && !t.Settings.Rebuys && !t.inHand(user) && t.Session.Players[user] != nil && t.Session.Players[user].Chips == 0:
		return refuse("chips", "You’re out of chips, and there are no rebuys here.")
	}
	if at := t.seatOf(user); at >= 0 {
		if !t.Seats[at].Leaving {
			return refuse("seated", "You’re already sitting.")
		}
		t.Seats[at].Leaving = false // they changed their mind before the hand was over
		return nil
	}
	t.unask(user) // this answers or replaces it
	if t.Settings.Approve && !runsTables(v.role) && !slices.Contains(t.Approved, user) {
		t.Asking = append(t.Asking, Ask{Person: v.Person, Seat: seat, Posts: post})
		return nil
	}
	return t.take(v.Person, seat, post, now)
}

// take sits somebody down, or puts them on the waiting list if no seat is free.
func (t *Table) take(p Person, seat int, post bool, now time.Time) error {
	if seat == AnySeat {
		seat = t.freeSeat(p.ID)
	} else if t.Seats[seat] != nil {
		return refuse("taken", "That seat is taken.")
	} else if w := t.holder(seat); w != nil && w.ID != p.ID {
		return refuse("held", "That seat is being held for %s.", w.Name)
	}
	if seat == AnySeat {
		if !slices.ContainsFunc(t.Queue, func(w Waiter) bool { return w.ID == p.ID }) {
			t.Queue = append(t.Queue, Waiter{Person: p, Seat: AnySeat})
		}
		return nil
	}
	t.unqueue(p.ID)
	s := &Seat{Person: p, Since: now, Owes: t.Positions != nil || t.playing(), Posts: post}
	if t.people[p.ID] == nil {
		s.Away = now
	}
	t.Seats[seat] = s
	if t.Session != nil {
		t.giveChips(p)
	}
	return nil
}

// Stand is somebody getting up, or off the waiting list. In the middle of a hand they
// fold, and their seat is free once it is over.
func (t *Table) Stand(user string, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	if t.unqueue(user) || t.unask(user) {
		return nil
	}
	at := t.seatOf(user)
	if at < 0 {
		return refuse("seat", "You aren’t sitting here.")
	}
	t.leave(at, now)
	return nil
}

func (t *Table) leave(at int, now time.Time) {
	if !t.inHand(t.Seats[at].ID) {
		t.Seats[at] = nil
		return
	}
	t.Seats[at].Leaving = true
	if h := t.Hand.Leave(at); len(h.Moves) > len(t.Hand.Moves) {
		t.moved(h, now)
	}
}

// SitOut stops dealing somebody in, or starts again. A hand they are in goes on.
func (t *Table) SitOut(user string, out, post bool, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	at := t.seatOf(user)
	if at < 0 {
		return refuse("seat", "You aren’t sitting here.")
	}
	t.Seats[at].Out, t.Seats[at].Posts = out, post
	return nil
}

// TopUp brings somebody back up to the starting chips, after the hand if they are in one.
func (t *Table) TopUp(user string, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	at := t.seatOf(user)
	switch {
	case at < 0:
		return refuse("seat", "You aren’t sitting here.")
	case t.Session == nil:
		return refuse("chips", "Everyone gets chips with the first hand.")
	case t.Ending:
		return refuse("chips", "The session is ending.")
	case !t.Settings.Rebuys:
		return refuse("chips", "There are no rebuys here.")
	case t.stack(user) >= t.Settings.Start:
		return refuse("chips", "You already have %d.", t.stack(user))
	}
	if t.inHand(user) {
		t.Seats[at].TopUp = true
	} else {
		t.topUp(t.Session.Players[user])
	}
	return nil
}

func (t *Table) topUp(p *Player) {
	p.Taken += t.Settings.Start - p.Chips
	p.Chips = t.Settings.Start
}

// giveChips is for somebody who has just sat down: what they had before in this session,
// or the starting chips.
func (t *Table) giveChips(who Person) {
	p := t.Session.Players[who.ID]
	if p == nil {
		p = &Player{Name: who.Name, Bank: seconds(t.Settings.Bank)}
		t.Session.Players[who.ID] = p
		t.topUp(p)
	} else if p.Chips == 0 && t.Settings.Rebuys {
		t.topUp(p)
	}
}

// offerSeats holds free seats for the people waiting, in order. It says whether anything
// changed.
func (t *Table) offerSeats(now time.Time) bool {
	for i, w := range t.Queue {
		if w.Seat != AnySeat && !now.Before(w.Until) {
			t.Queue = slices.Delete(t.Queue, i, i+1)
			return true
		}
	}
	for seat, s := range t.Seats {
		if s != nil || t.holder(seat) != nil {
			continue
		}
		next := slices.IndexFunc(t.Queue, func(w Waiter) bool { return w.Seat == AnySeat })
		if next < 0 {
			return false
		}
		if t.people[t.Queue[next].ID] == nil {
			t.Queue = slices.Delete(t.Queue, next, next+1)
		} else {
			t.Queue[next].Seat, t.Queue[next].Until = seat, now.Add(seatHeld)
		}
		return true
	}
	return false
}

// holder is who a free seat is being held for.
func (t *Table) holder(seat int) *Waiter {
	for i := range t.Queue {
		if t.Queue[i].Seat == seat {
			return &t.Queue[i]
		}
	}
	return nil
}

// freeSeat is the seat held for somebody, or else the first that isn't held for another.
func (t *Table) freeSeat(user string) int {
	free := AnySeat
	for i := len(t.Seats) - 1; i >= 0; i-- {
		if t.Seats[i] != nil {
			continue
		}
		w := t.holder(i)
		if w != nil && w.ID == user {
			return i
		}
		if w == nil {
			free = i
		}
	}
	return free
}

func (t *Table) unqueue(user string) bool {
	before := len(t.Queue)
	t.Queue = slices.DeleteFunc(t.Queue, func(w Waiter) bool { return w.ID == user })
	return len(t.Queue) < before
}

func (t *Table) unask(user string) bool {
	before := len(t.Asking)
	t.Asking = slices.DeleteFunc(t.Asking, func(a Ask) bool { return a.ID == user })
	return len(t.Asking) < before
}
