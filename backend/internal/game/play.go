package game

import (
	"errors"
	"math/rand/v2"
	"time"

	"github.com/inox/inox/backend/internal/game/poker"
)

// errStale is a move for a decision that isn't the one being waited for: sent twice, too
// late, or for another hand. It is dropped without an answer, because the player has
// already been sent what came of it.
var errStale = errors.New("a move for another decision")

// in says whether somebody would be dealt into a hand.
func (t *Table) in(s *Seat) bool {
	return !s.Out && !s.Leaving && (t.Session == nil || t.Session.Players[s.ID].Chips > 0)
}

// ready counts the players a hand could start with. Somebody who has lost their connection
// is still dealt in until they have run out of time twice, but doesn't count here.
func (t *Table) ready() int {
	n := 0
	for _, s := range t.Seats {
		if s != nil && t.in(s) && t.people[s.ID] != nil {
			n++
		}
	}
	return n
}

// deal starts the next hand. There must be two players ready.
func (t *Table) deal(now time.Time) {
	if t.Session == nil {
		t.Session = newSession(now)
		for _, s := range t.Seats {
			if s != nil {
				t.giveChips(s.Person)
			}
		}
	}
	var sitters []poker.Sitter
	for i, s := range t.Seats {
		if s != nil {
			sitters = append(sitters, poker.Sitter{Seat: i, In: t.in(s), Owes: s.Owes, Posts: s.Posts})
		}
	}
	var l poker.Lineup
	if t.Positions == nil {
		l, _ = poker.FirstLineup(len(t.Seats), rand.New(t.source).IntN(len(t.Seats)), sitters)
	} else {
		l, _ = poker.NextLineup(len(t.Seats), *t.Positions, sitters)
	}

	var entries []poker.Entry
	t.Dealt = map[int]Person{}
	for _, seat := range l.Dealt {
		s := t.Seats[seat]
		t.Dealt[seat] = s.Person
		entries = append(entries, poker.Entry{Seat: seat, Stack: t.Session.Players[s.ID].Chips})
		s.Owes, s.Posts = false, false
	}
	for _, seat := range l.Posts {
		for i := range entries {
			entries[i].Posts = entries[i].Posts || entries[i].Seat == seat
		}
	}
	for _, seat := range l.Missed {
		t.Seats[seat].Owes = true
	}
	h, err := poker.Deal(t.Settings.stakes(), l.Positions, entries, poker.Shuffle(t.source))
	if err != nil {
		panic(err) // the table is broken: see Floor for what happens then
	}
	t.NextHand, t.HandStarted, t.Cancelled = time.Time{}, now, 0
	t.Number++
	t.moved(h, now)
}

// Act makes a move. Hand and turn say which decision it is for, as the player was sent
// them. The error is a *Refusal to show the player, or errStale.
func (t *Table) Act(user string, hand, turn int, a poker.Action, now time.Time) error {
	if t.frozen() {
		return refuse("back", "Waiting for players to come back.")
	}
	t.touch(user, now)
	t.Advance(now)
	if hand != t.Number || turn != t.Turn || !t.playing() {
		return errStale
	}
	at := t.seatOf(user)
	if at < 0 {
		return refuse("seat", "You aren’t sitting here.")
	}
	h, err := t.Hand.Act(at, a)
	if err != nil {
		return err
	}
	if over := now.Sub(t.TurnEnds); over > 0 {
		p := t.Session.Players[user]
		p.Bank = max(0, p.Bank-over)
	}
	t.moved(h, now)
	return nil
}

// Speaking gives somebody time to finish a command they are saying as their clock runs out.
// Anything but that is errStale: pages ask without being told to, so nobody waits for an
// answer.
func (t *Table) Speaking(user string, hand, turn int, now time.Time) error {
	if t.frozen() {
		return errStale
	}
	ends := t.TurnEnds
	t.touch(user, now)
	t.Advance(now)
	if hand != t.Number || turn != t.Turn || !t.playing() || t.Talking {
		return errStale
	}
	// Between streets it is nobody's turn, and people who only watch have no seat either.
	if t.Hand.Stage != poker.Betting || t.seatOf(user) != t.Hand.Turn {
		return errStale
	}
	if !t.TurnEnds.Equal(ends) {
		return nil // they had been given up on, and now have all their time again
	}
	if t.turnDeadline().Sub(now) > nearLimit {
		return errStale
	}
	t.Talking = true
	return nil
}

// HeardVoice counts what became of something a player said. What isn't one of these, or
// comes from somebody who isn't playing, doesn't count.
func (t *Table) HeardVoice(user, what string) {
	if t.Session == nil || t.seatOf(user) < 0 {
		return
	}
	switch v := &t.Session.Voice; what {
	case "understood":
		v.Understood++
	case "cancelled":
		v.Cancelled++
	case "missed":
		v.Missed++
	}
}

// Show turns up a hand its player didn't have to show.
func (t *Table) Show(user string, hand int, now time.Time) error {
	now = t.clock(now)
	t.touch(user, now)
	if hand != t.Number || t.Hand == nil {
		return errStale
	}
	h, err := t.Hand.Show(t.dealtSeat(user))
	if err != nil {
		return err
	}
	t.Hand = &Hand{h}
	if t.Session != nil {
		t.recordHand()
	}
	return nil
}

// moved puts the hand in its next position and starts the clock for it.
func (t *Table) moved(h poker.Hand, now time.Time) {
	old := t.Hand
	t.Hand = &Hand{h}
	if old != nil && old.Stage == poker.Betting && h.Stage == poker.Betting && old.Turn == h.Turn && old.Street == h.Street {
		return // somebody else left, and it's the same decision for the same player
	}
	t.Turn++
	t.Talking = false
	switch h.Stage {
	case poker.Betting:
		t.TurnEnds = now.Add(seconds(t.Settings.Act))
		if t.Seats[h.Turn].Timeouts >= 2 {
			t.TurnEnds = now.Add(quickTurn)
		}
	case poker.Dealing:
		t.StreetAt = now.Add(streetPause)
		if h.FaceUp {
			t.StreetAt = now.Add(runoutPause)
		}
	case poker.Over:
		t.finish(now)
	}
}

// turnDeadline is when the player to act has run out of everything: the time to act, the
// time bank, and a moment for a move that is on its way.
func (t *Table) turnDeadline() time.Time {
	s := t.Seats[t.Hand.Turn]
	if s.Timeouts >= 2 {
		return t.TurnEnds
	}
	return t.TurnEnds.Add(t.Session.Players[s.ID].Bank + t.extra() + grace)
}

// extra is what the player to act has on top of their time bank.
func (t *Table) extra() time.Duration {
	if t.Talking {
		return speakingTime
	}
	return 0
}

// timeUp plays for somebody who hasn't: they check if it's free, and fold if not. The
// second time in a row also sits them out.
func (t *Table) timeUp(now time.Time) {
	at := t.Hand.Turn
	s := t.Seats[at]
	if s.Timeouts < 2 {
		t.Session.Players[s.ID].Bank = 0
		s.Timeouts++
	}
	if s.Timeouts == 2 {
		s.Out = true
		if s.Away.IsZero() {
			s.Away = now
		}
	}
	a := poker.Action{Kind: poker.Fold}
	if t.Hand.Options().Check {
		a.Kind = poker.Check
	}
	h, err := t.Hand.Act(at, a)
	if err != nil {
		panic(err)
	}
	t.moved(h, now)
}

// finish hands out the chips of a hand that is over.
func (t *Table) finish(now time.Time) {
	for _, p := range t.Hand.Players {
		s := t.Seats[p.Seat]
		have := t.Session.Players[s.ID]
		have.Chips = p.Stack
		have.Hands++
		// Chips for a hand that never comes would only make the record look odd.
		if s.TopUp && !t.Ending && have.Chips < t.Settings.Start {
			t.topUp(have)
		}
		s.TopUp = false
		if have.Chips == 0 && !t.Settings.Rebuys {
			s.Leaving = true
		}
	}
	t.Session.Hands++
	at := t.Hand.Positions
	t.Positions = &at
	t.HandEnded = now
	t.SettleAt = now.Add(seconds(t.Settings.Pause))
	t.recordHand()
}

// settle is for when a result has been up long enough to move on.
func (t *Table) settle(now time.Time) {
	t.SettleAt = time.Time{}
	t.clearLeaving()
	if t.Ending || t.oneHasEverything() {
		t.endSession(now)
		return
	}
	if t.Next != nil {
		t.apply(*t.Next)
	}
	t.NextHand = now
}

func (t *Table) clearLeaving() {
	for i, s := range t.Seats {
		if s != nil && s.Leaving {
			t.Seats[i] = nil
		}
	}
}

// oneHasEverything says whether the game is decided: nobody else has a chip, and there
// are no more to be had.
func (t *Table) oneHasEverything() bool {
	with := 0
	for _, p := range t.Session.Players {
		if p.Chips > 0 {
			with++
		}
	}
	return !t.Settings.Rebuys && with == 1
}
