package game

import (
	"errors"
	"fmt"
	"math/rand/v2"
	"slices"
	"sync/atomic"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
)

// evening is a table with made-up time, so that ten minutes take none.
type evening struct {
	*Table
	t   *testing.T
	now time.Time
}

// newEvening opens a table with these people connected. The first is its owner.
func newEvening(t *testing.T, s Settings, people ...string) *evening {
	t.Helper()
	e := &evening{t: t, Table: NewTable("room", "Friday poker", s), now: time.Date(2027, 1, 1, 20, 0, 0, 0, time.UTC)}
	e.source = rand.NewPCG(1, 2)
	for i, name := range people {
		role := domain.RoleMember
		if i == 0 {
			role = domain.RoleOwner
		}
		e.Arrive(Person{ID: name, Name: name}, role, e.now)
	}
	return e
}

// dealt is an evening where everybody has sat down in order and the first hand is out.
func dealt(t *testing.T, s Settings, people ...string) *evening {
	t.Helper()
	e := newEvening(t, s, people...)
	for i, name := range people {
		e.ok(e.Sit(name, i, false, e.now))
	}
	e.ok(e.Host(people[0], HostCommand{Do: "start"}, e.now))
	if !e.playing() {
		t.Fatal("no hand was dealt")
	}
	return e
}

func (e *evening) ok(err error) {
	e.t.Helper()
	if err != nil {
		e.t.Fatal(err)
	}
}

func (e *evening) refused(err error, code string) {
	e.t.Helper()
	var r *Refusal
	if !errors.As(err, &r) || r.Code != code {
		e.t.Errorf("got %v, want it refused as %q", err, code)
	}
}

// wait lets time pass, doing what is due when it is due.
func (e *evening) wait(d time.Duration) {
	e.t.Helper()
	until := e.now.Add(d)
	for range 10_000 {
		w := e.Wake()
		if w.IsZero() || w.After(until) {
			e.now = until
			e.Advance(e.now)
			return
		}
		if w.Before(e.now) {
			w = e.now
		}
		e.now = w
		e.Advance(e.now)
	}
	e.t.Fatal("time stands still")
}

// Host also does what that makes due, as Floor does after every message.
func (e *evening) Host(user string, c HostCommand, now time.Time) error {
	err := e.Table.Host(user, c, now)
	e.Advance(now)
	return err
}

// turn is whose turn it is, or nobody's.
func (e *evening) turn() string {
	if !e.playing() || e.Hand.Turn == poker.Nobody {
		return ""
	}
	return e.Seats[e.Hand.Turn].ID
}

// act makes a move for whoever's turn it is.
func (e *evening) act(kind poker.Kind, to ...int) {
	e.t.Helper()
	a := poker.Action{Kind: kind}
	if len(to) > 0 {
		a.To = to[0]
	}
	e.ok(e.Act(e.turn(), e.Number, e.Turn, a, e.now))
}

// stay checks for whoever's turn it is, or calls if there is a bet.
func (e *evening) stay() {
	e.t.Helper()
	if e.Hand.Options().Check {
		e.act(poker.Check)
	} else {
		e.act(poker.Call)
	}
}

// foldOut ends the hand with everybody folding to the last one.
func (e *evening) foldOut() {
	e.t.Helper()
	for number := e.Number; e.playing() && e.Number == number; {
		if e.turn() == "" {
			e.wait(time.Second)
			continue
		}
		e.act(poker.Fold)
	}
}

func (e *evening) chips(name string) int { return e.stack(name) }

func (e *evening) seated() []string {
	var names []string
	for _, s := range e.Seats {
		if s != nil {
			names = append(names, s.ID)
		}
	}
	return names
}

func TestTheFirstHand(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha", "mei")
	e.refused(e.Host("robin", HostCommand{Do: "start"}, e.now), "players")
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", 3, false, e.now))
	e.wait(time.Minute)
	if e.playing() || e.Number != 0 {
		t.Fatal("a hand was dealt before the host started")
	}
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	if !e.playing() || e.Number != 1 || e.chips("robin")+e.chips("asha") != 2000-15 {
		t.Fatalf("hand %d, playing %v, chips %d and %d", e.Number, e.playing(), e.chips("robin"), e.chips("asha"))
	}
	e.foldOut()
	if e.playing() || e.Session.Hands != 1 {
		t.Fatalf("hands %d", e.Session.Hands)
	}
	e.wait(4 * time.Second)
	if e.Number != 1 {
		t.Error("the next hand came too soon")
	}
	e.wait(time.Second)
	if e.Number != 2 || !e.playing() {
		t.Errorf("no second hand: number %d", e.Number)
	}
}

func TestSittingDown(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha", "mei", "tom")
	e.ok(e.Sit("robin", 2, false, e.now))
	e.refused(e.Sit("asha", 2, false, e.now), "taken")
	e.refused(e.Sit("asha", 6, false, e.now), "seat")
	e.refused(e.Sit("asha", -2, false, e.now), "seat")
	e.refused(e.Sit("nobody", 1, false, e.now), "here")
	e.ok(e.Sit("asha", AnySeat, false, e.now))
	e.refused(e.Sit("robin", 4, false, e.now), "seated")
	if got := e.seated(); !slices.Equal(got, []string{"asha", "robin"}) {
		t.Fatalf("seated: %v", got)
	}
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))

	// A newcomer at a running table pays to join, or waits for the blind.
	e.ok(e.Sit("mei", 3, true, e.now))
	e.ok(e.Sit("tom", 1, false, e.now))
	if e.chips("mei") != 1000 {
		t.Errorf("a newcomer has %d chips", e.chips("mei"))
	}
	e.foldOut()
	e.wait(5 * time.Second)
	if p := e.Hand.Players; len(p) < 3 {
		t.Errorf("only %d were dealt in", len(p))
	}
	for range 6 {
		e.foldOut()
		e.wait(5 * time.Second)
	}
	if p := e.Hand.Players; len(p) != 4 {
		t.Errorf("%d are playing after the blind has been everywhere", len(p))
	}
}

func TestWhoMayDoWhat(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha", "mei", "tom", "ana")
	e.SetRole("asha", domain.RoleModerator)
	e.SetRole("tom", domain.RoleGuest)
	e.refused(e.Sit("tom", 0, false, e.now), "guest")
	e.ok(e.Sit("mei", 0, false, e.now))
	e.ok(e.Sit("asha", 1, false, e.now))
	e.ok(e.Sit("ana", 2, false, e.now))
	e.refused(e.Host("mei", HostCommand{Do: "start"}, e.now), "host")
	e.ok(e.Host("asha", HostCommand{Do: "start"}, e.now))
	e.ok(e.Host("asha", HostCommand{Do: "pause"}, e.now))
	e.refused(e.Host("asha", HostCommand{Do: "dance"}, e.now), "host")

	// With the owner and every moderator gone, whoever has sat longest keeps things going.
	e.Depart("robin", e.now)
	e.Depart("asha", e.now)
	e.ok(e.Host("mei", HostCommand{Do: "start"}, e.now))
	e.ok(e.Host("mei", HostCommand{Do: "pause"}, e.now))
	e.refused(e.Host("mei", HostCommand{Do: "stand", User: "asha"}, e.now), "host")
	e.refused(e.Host("mei", HostCommand{Do: "end"}, e.now), "host")
	e.refused(e.Host("tom", HostCommand{Do: "start"}, e.now), "host")
	e.Arrive(Person{ID: "robin", Name: "robin"}, domain.RoleOwner, e.now)
	e.refused(e.Host("mei", HostCommand{Do: "start"}, e.now), "host")
}

func TestTheWaitingList(t *testing.T) {
	s := Defaults()
	s.Seats = 2
	e := newEvening(t, s, "robin", "asha", "mei", "tom", "ana")
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", AnySeat, false, e.now))
	for _, name := range []string{"mei", "tom", "ana"} {
		e.ok(e.Sit(name, AnySeat, false, e.now))
	}
	e.ok(e.Sit("tom", AnySeat, false, e.now)) // asking twice doesn't count twice
	if len(e.Queue) != 3 {
		t.Fatalf("waiting: %+v", e.Queue)
	}
	e.Depart("mei", e.now)
	e.ok(e.Stand("asha", e.now))
	e.Advance(e.now)
	// Mei isn't here, so the seat is Tom's for half a minute.
	e.refused(e.Sit("ana", 1, false, e.now), "held")
	e.wait(29 * time.Second)
	e.refused(e.Sit("ana", 1, false, e.now), "held")
	e.wait(time.Second)
	e.ok(e.Sit("ana", 1, false, e.now))
	if len(e.Queue) != 0 || !slices.Equal(e.seated(), []string{"robin", "ana"}) {
		t.Errorf("waiting %+v, seated %v", e.Queue, e.seated())
	}
	// Stand also takes somebody off the list.
	e.ok(e.Sit("tom", AnySeat, false, e.now))
	e.ok(e.Stand("tom", e.now))
	if len(e.Queue) != 0 {
		t.Errorf("waiting %+v", e.Queue)
	}
}

func TestApproval(t *testing.T) {
	s := Defaults()
	s.Approve = true
	e := newEvening(t, s, "robin", "asha", "mei")
	e.ok(e.Sit("robin", 0, false, e.now)) // the host doesn't ask themselves
	e.ok(e.Sit("asha", 1, false, e.now))
	e.ok(e.Sit("mei", 1, false, e.now))
	if len(e.Asking) != 2 || len(e.seated()) != 1 {
		t.Fatalf("asking %+v, seated %v", e.Asking, e.seated())
	}
	e.ok(e.Host("robin", HostCommand{Do: "approve", User: "asha"}, e.now))
	// The seat Mei wanted has gone since, so they get another.
	e.ok(e.Host("robin", HostCommand{Do: "approve", User: "mei"}, e.now))
	if got := e.seated(); !slices.Equal(got, []string{"robin", "asha", "mei"}) || len(e.Asking) != 0 {
		t.Fatalf("seated %v, asking %+v", got, e.Asking)
	}
	e.ok(e.Stand("mei", e.now))
	e.ok(e.Sit("mei", 4, false, e.now))
	if len(e.seated()) != 3 {
		t.Error("somebody approved had to ask again")
	}
	e.ok(e.Stand("asha", e.now))
	e.Approved = nil
	e.ok(e.Sit("asha", 1, false, e.now))
	e.ok(e.Host("robin", HostCommand{Do: "decline", User: "asha"}, e.now))
	if len(e.Asking) != 0 || len(e.seated()) != 2 {
		t.Errorf("asking %+v, seated %v", e.Asking, e.seated())
	}
}

func TestSittingDownAnswersYourOwnQuestion(t *testing.T) {
	s := Defaults()
	s.Approve = true
	e := newEvening(t, s, "robin", "asha")
	e.ok(e.Sit("asha", 1, false, e.now))
	e.SetRole("asha", domain.RoleModerator) // who doesn't have to ask
	e.ok(e.Sit("asha", 2, false, e.now))
	e.refused(e.Host("robin", HostCommand{Do: "approve", User: "asha"}, e.now), "person")
	if got := e.seated(); !slices.Equal(got, []string{"asha"}) || len(e.Asking) != 0 {
		t.Errorf("seated %v, asking %+v", got, e.Asking)
	}
}

func TestGettingUp(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	first := e.turn()
	e.act(poker.Raise, 100)
	second := e.turn()
	e.act(poker.Call)
	third := e.turn()

	// Not their turn: they fold, and their chips stay in the middle.
	e.ok(e.Stand(first, e.now))
	if e.turn() != third || !e.Seats[e.seatOf(first)].Leaving {
		t.Fatalf("turn of %s, want %s", e.turn(), third)
	}
	// Their turn: play goes on to the next, here ending the hand.
	e.ok(e.Stand(third, e.now))
	if e.playing() || e.chips(second) <= 1000 {
		t.Fatalf("playing %v, %s has %d", e.playing(), second, e.chips(second))
	}
	e.wait(5 * time.Second)
	if got := e.seated(); !slices.Equal(got, []string{second}) || e.playing() {
		t.Fatalf("still seated: %v", got)
	}

	// Coming back brings back the same chips.
	e.ok(e.Sit(first, 5, false, e.now))
	if e.chips(first) != 900 || e.Session.Players[first].Taken != 1000 {
		t.Errorf("came back to %d chips, having taken %d", e.chips(first), e.Session.Players[first].Taken)
	}
}

func TestLeavingWhileAllIn(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	first := e.turn()
	e.act(poker.AllIn)
	e.ok(e.Stand(first, e.now))
	e.act(poker.Call)
	if !e.Hand.FaceUp {
		t.Fatal("the hand should play on")
	}
	e.wait(20 * time.Second)
	if e.Session.Hands != 1 || e.seatOf(first) >= 0 {
		t.Errorf("hands %d, seat %d", e.Session.Hands, e.seatOf(first))
	}
	if total := e.Session.Players["robin"].Chips + e.Session.Players["asha"].Chips; total != 2000 {
		t.Errorf("%d chips", total)
	}
}

func TestTheClock(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	slow := e.turn()
	e.wait(30*time.Second + 20*time.Second)
	if e.turn() != slow {
		t.Fatal("the time bank wasn't used")
	}
	e.act(poker.Call)
	if got := e.Session.Players[slow].Bank; got != 40*time.Second {
		t.Errorf("%v left in the bank, want 40s", got)
	}
	// Getting up and sitting down again doesn't fill it.
	e.foldOut()
	e.ok(e.Stand(slow, e.now))
	e.ok(e.Sit(slow, AnySeat, false, e.now))
	if got := e.Session.Players[slow].Bank; got != 40*time.Second {
		t.Errorf("%v in the bank after coming back", got)
	}

	// Out of time altogether, with a second of grace: fold, as there is a bet to call.
	e = dealt(t, Defaults(), "robin", "asha", "mei")
	slow = e.turn()
	e.wait(90*time.Second + 900*time.Millisecond)
	if e.turn() != slow {
		t.Fatal("no second of grace")
	}
	e.wait(100 * time.Millisecond)
	if p := e.Hand.Players[0]; e.turn() == slow || !slices.ContainsFunc(e.Hand.Players, func(p poker.Player) bool { return p.Folded }) {
		t.Errorf("nobody was folded: %+v", p)
	}
	if e.Session.Players[slow].Bank != 0 {
		t.Error("the bank isn't empty")
	}
	// The big blind may check, so running out of time checks.
	e.act(poker.Call)
	big := e.turn()
	e.wait(91 * time.Second)
	if p := e.Hand.Players[e.seatOf(big)]; p.Folded || len(e.Hand.Board) != 0 && len(e.Hand.Board) != 3 {
		t.Errorf("the big blind should have checked: %+v", p)
	}
}

// Somebody whose time runs out in the middle of "raise to two hun…" may finish.
func TestSpeakingAsTheClockRunsOut(t *testing.T) {
	late := 89 * time.Second // of 30 to act and 60 in the bank
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	slow := e.turn()
	speak := func(user string, turn int) error { return e.Speaking(user, e.Number, turn, e.now) }

	e.wait(late - 10*time.Second)
	if err := speak(slow, e.Turn); err == nil {
		t.Error("time was given with 11 seconds left")
	}
	e.wait(10 * time.Second)
	for name, err := range map[string]error{
		"somebody else's turn": speak(other(e, slow), e.Turn),
		"a turn that is over":  speak(slow, e.Turn-1),
		"another hand":         e.Speaking(slow, e.Number+1, e.Turn, e.now),
	} {
		if err == nil {
			t.Error("time was given for", name)
		}
	}
	e.ok(speak(slow, e.Turn))
	if got := e.View(slow, e.now).Clock; got.Left != 0 || got.Bank != 4000 {
		t.Errorf("the clock shows %+v, want the second that was left and 3 more", got)
	}
	e.wait(3900 * time.Millisecond)
	if err := speak(slow, e.Turn); err == nil {
		t.Error("time was given twice")
	}
	if e.turn() != slow {
		t.Fatal("they didn't get 3 more seconds")
	}
	e.act(poker.Call)
	if got := e.Session.Players[slow].Bank; got != 0 {
		t.Errorf("%v left in the bank", got)
	}

	// The next player gets their own, and it ends.
	next := e.turn()
	e.wait(late)
	e.ok(speak(next, e.Turn))
	e.wait(5*time.Second - time.Millisecond)
	if e.turn() != next {
		t.Fatal("their time was up early")
	}
	e.wait(time.Millisecond)
	if e.turn() == next {
		t.Error("their time never ends")
	}
}

// Between streets nobody is to act, and nobody is also where a watcher sits.
func TestSpeakingBetweenStreets(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	for e.Hand.Stage == poker.Betting {
		if e.Hand.Options().Check {
			e.act(poker.Check)
		} else {
			e.act(poker.Call)
		}
	}
	if e.Hand.Stage != poker.Dealing {
		t.Fatalf("the hand is at stage %v", e.Hand.Stage)
	}
	for _, user := range []string{"robin", "somebody who watches"} {
		if err := e.Speaking(user, e.Number, e.Turn, e.now); err == nil {
			t.Error("time was given to", user)
		}
	}
}

func TestSpeakingAfterTwoTimeouts(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	gone := e.turn()
	e.Seats[e.seatOf(gone)].Timeouts = 2
	e.TurnEnds = e.now.Add(quickTurn)
	e.ok(e.Speaking(gone, e.Number, e.Turn, e.now))
	if got := e.View(gone, e.now).Clock.Bank; got != 60_000 {
		t.Errorf("%d ms in the bank of somebody who is back", got)
	}
}

func TestVoiceCounts(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha", "mei")
	e.HeardVoice("robin", "understood") // there is no session to count for yet
	for i, name := range []string{"robin", "asha"} {
		e.ok(e.Sit(name, i, false, e.now))
	}
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	for _, what := range []string{"understood", "understood", "cancelled", "missed", "fold", ""} {
		e.HeardVoice("robin", what)
	}
	e.HeardVoice("mei", "missed") // only watches
	want := VoiceCounts{Understood: 2, Cancelled: 1, Missed: 1}
	if e.Session.Voice != want {
		t.Errorf("counted %+v, want %+v", e.Session.Voice, want)
	}
	e.restart(time.Minute)
	e.back("robin", "asha")
	e.foldOut()
	if got := e.Records[len(e.Records)-1].Session.Voice; got != want {
		t.Errorf("recorded %+v, want %+v", got, want)
	}
}

func TestTwoTimeoutsSitYouOut(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	gone := e.turn()
	for e.Seats[e.seatOf(gone)].Timeouts < 2 {
		if e.turn() == gone {
			e.wait(91 * time.Second)
		} else if e.turn() != "" {
			e.stay()
		} else {
			e.wait(time.Second)
		}
		if e.Session.Hands > 3 {
			t.Fatal("never sat out")
		}
	}
	if s := e.Seats[e.seatOf(gone)]; !s.Out || s.Away.IsZero() {
		t.Fatalf("not sat out: %+v", s)
	}
	sat := e.Seats[e.seatOf(gone)].Away
	for e.now.Sub(sat) < 9*time.Minute {
		if who := e.turn(); who == gone {
			before := e.now
			e.wait(time.Second)
			if e.turn() == gone {
				t.Fatalf("still waiting for %s after %v", gone, e.now.Sub(before))
			}
		} else if who != "" {
			e.stay()
		} else {
			e.wait(time.Second)
		}
	}
	if e.seatOf(gone) < 0 {
		t.Fatal("the seat went early")
	}
	e.refused(e.Sit(gone, 5, false, e.now), "seated")
	if s := e.Seats[e.seatOf(gone)]; !s.Away.IsZero() || s.Timeouts != 0 || !s.Out {
		t.Errorf("touching something should keep the seat: %+v", s)
	}
	e.ok(e.SitOut(gone, false, true, e.now))
	if s := e.Seats[e.seatOf(gone)]; s.Out || !s.Posts {
		t.Errorf("not back in: %+v", s)
	}
}

func TestSittingOut(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei", "tom")
	e.ok(e.SitOut("mei", true, false, e.now))
	if e.Hand.Players[2].Folded {
		t.Fatal("sitting out folded a hand that was being played")
	}
	e.foldOut()
	for range 4 {
		e.wait(5 * time.Second)
		if len(e.Hand.Players) != 3 {
			t.Fatalf("%d were dealt in", len(e.Hand.Players))
		}
		e.foldOut()
	}
	if !e.Seats[2].Owes {
		t.Error("the blind went past and nothing is owed")
	}
	e.wait(time.Hour)
	if e.seatOf("mei") < 0 {
		t.Error("the seat of somebody who is here was given away")
	}
	e.refused(e.SitOut("nobody", true, false, e.now), "seat")
}

func TestLosingTheConnection(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	gone := e.turn()
	e.Depart(gone, e.now)
	e.wait(30 * time.Second)
	if e.turn() != gone {
		t.Fatal("their clock should still run")
	}
	e.Arrive(Person{ID: gone, Name: gone}, domain.RoleMember, e.now)
	e.act(poker.Call)
	e.Depart(gone, e.now)
	if s := e.Seats[e.seatOf(gone)]; s.Away.IsZero() {
		t.Error("nobody noticed they are gone")
	}
	for range 200 {
		if e.seatOf(gone) < 0 {
			break
		}
		e.wait(5 * time.Second)
	}
	if e.seatOf(gone) >= 0 || e.now.Sub(e.Session.Started) < 10*time.Minute {
		t.Errorf("seat %d after %v", e.seatOf(gone), e.now.Sub(e.Session.Started))
	}
	// Two tabs are one person.
	e = dealt(t, Defaults(), "robin", "asha")
	e.Arrive(Person{ID: "asha", Name: "asha"}, domain.RoleMember, e.now)
	e.Depart("asha", e.now)
	if !e.Seats[1].Away.IsZero() {
		t.Error("closing one of two tabs isn't leaving")
	}
	// With one of two left connected the hand finishes, and no other starts.
	e.Depart("asha", e.now)
	e.wait(5 * time.Minute)
	if e.playing() || e.Session.Hands != 1 {
		t.Errorf("playing %v after %d hands", e.playing(), e.Session.Hands)
	}
	e.Arrive(Person{ID: "asha", Name: "asha"}, domain.RoleMember, e.now)
	e.Advance(e.now)
	e.wait(5 * time.Second)
	if !e.playing() {
		t.Error("play should go on by itself")
	}
}

func TestChips(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha")
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", 1, false, e.now))
	e.refused(e.TopUp("robin", e.now), "chips")
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	e.act(poker.Raise, 300)
	e.act(poker.Fold)
	loser := "robin"
	if e.chips("asha") < e.chips("robin") {
		loser = "asha"
	}
	e.ok(e.TopUp(loser, e.now))
	if e.chips(loser) != 1000 || e.Session.Players[loser].Taken != 1010 {
		t.Errorf("%d chips, %d taken", e.chips(loser), e.Session.Players[loser].Taken)
	}
	e.refused(e.TopUp(loser, e.now), "chips")

	// In the middle of a hand it waits for the end of it.
	e.wait(5 * time.Second)
	who := e.turn()
	e.act(poker.Raise, 400)
	e.ok(e.TopUp(who, e.now))
	if e.chips(who) != 600 && e.chips(who) != 610 {
		t.Fatalf("topped up during a hand: %d", e.chips(who))
	}
	e.act(poker.Call)
	for e.playing() {
		if e.turn() == "" {
			e.wait(time.Second)
		} else if e.turn() == who {
			e.act(poker.Fold)
		} else {
			e.act(poker.Check)
		}
	}
	if e.chips(who) != 1000 {
		t.Errorf("no chips after the hand: %d", e.chips(who))
	}
}

func TestNoChipsOnceTheSessionIsEnding(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	e.act(poker.Raise, 300)
	e.act(poker.Fold)
	loser := "robin"
	if e.chips("asha") < e.chips("robin") {
		loser = "asha"
	}
	if !e.View(loser, e.now).Me.CanTopUp {
		t.Fatal("whoever lost can have chips for the next hand")
	}
	e.ok(e.Host("robin", HostCommand{Do: "end"}, e.now))
	if e.Session == nil || e.View(loser, e.now).Me.CanTopUp {
		t.Error("no hand comes any more, so chips would only change their result")
	}
	e.refused(e.TopUp(loser, e.now), "chips")
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	e.ok(e.TopUp(loser, e.now))
}

func TestChangingTheSettingsBackLeavesNothingWaiting(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	other := Defaults()
	other.Act = 60
	e.ok(e.Change(other))
	if e.Next == nil || *e.Next != other {
		t.Fatalf("waiting for the next hand: %+v", e.Next)
	}
	e.ok(e.Change(Defaults()))
	if e.Next != nil {
		t.Errorf("still waiting: %+v", e.Next)
	}
}

func TestChipsAskedForBeforeTheEndAreNotPaidOut(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	who := e.turn()
	e.act(poker.Raise, 400)
	e.ok(e.TopUp(who, e.now))
	e.ok(e.Host("robin", HostCommand{Do: "end"}, e.now))
	e.act(poker.Call)
	for e.playing() {
		if e.turn() == "" {
			e.wait(time.Second)
		} else if e.turn() == who {
			e.act(poker.Fold)
		} else {
			e.act(poker.Check)
		}
	}
	if p := e.Session.Players[who]; p.Taken != 1000 || p.Chips != 600 {
		t.Errorf("finished with %d of %d, want 600 of 1000", p.Chips, p.Taken)
	}
}

func allIn(e *evening) {
	e.t.Helper()
	for e.playing() {
		if e.turn() == "" {
			e.wait(time.Second)
		} else {
			e.act(poker.AllIn)
		}
	}
}

func TestRunningOutOfChips(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	allIn(e)
	e.wait(5 * time.Second)
	var broke string
	for name, p := range e.Session.Players {
		if p.Chips == 0 {
			broke = name
		}
	}
	if broke == "" {
		t.Skip("this deck split the pot")
	}
	if e.seatOf(broke) < 0 {
		t.Fatal("with rebuys on they keep their seat")
	}
	e.ok(e.TopUp(broke, e.now))
	if e.chips(broke) != 1000 {
		t.Errorf("%d chips", e.chips(broke))
	}

	s := Defaults()
	s.Rebuys = false
	e = dealt(t, s, "robin", "asha")
	allIn(e)
	e.wait(4 * time.Second)
	if e.Session == nil {
		t.Fatal("the result wasn't left on screen")
	}
	e.wait(time.Second)
	if e.Session != nil || e.Last == nil || e.Last.Hands != 1 || e.Last.Ended.IsZero() || e.Running {
		t.Fatalf("one player has everything, so the session is over: %+v", e.Last)
	}
	if len(e.seated()) != 1 {
		t.Errorf("somebody without chips is still seated: %v", e.seated())
	}
}

func TestPausingAndEnding(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	e.ok(e.Host("robin", HostCommand{Do: "pause"}, e.now))
	if !e.playing() {
		t.Fatal("pausing stopped the hand")
	}
	e.foldOut()
	e.wait(time.Minute)
	if e.Number != 1 {
		t.Error("another hand was dealt")
	}
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	if e.Number != 2 || !e.playing() {
		t.Fatal("play didn't go on")
	}
	e.ok(e.Host("robin", HostCommand{Do: "end"}, e.now))
	if !e.playing() {
		t.Fatal("ending stopped the hand")
	}
	e.foldOut()
	e.wait(5 * time.Second)
	if e.Session != nil || e.Last.Hands != 2 || e.playing() {
		t.Fatalf("session %+v, last %+v", e.Session, e.Last)
	}
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	if e.Session.Players["robin"].Taken != 1000 || e.chips("robin")+e.chips("asha") != 1985 || e.Number != 3 {
		t.Errorf("a new session should give everyone new chips: hand %d, %d and %d", e.Number, e.chips("robin"), e.chips("asha"))
	}

	// Ten minutes with nobody there end it too.
	e.foldOut()
	e.Depart("robin", e.now)
	e.Depart("asha", e.now)
	e.wait(10*time.Minute + time.Minute)
	if e.Session != nil || len(e.seated()) != 0 {
		t.Errorf("session %+v, seated %v", e.Session, e.seated())
	}
}

func TestAGuestFinishesTheHand(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	who := e.turn()
	e.SetRole(who, domain.RoleGuest)
	if e.turn() != who {
		t.Fatal("they should finish the hand")
	}
	e.act(poker.Call)
	e.foldOut()
	e.wait(5 * time.Second)
	if e.seatOf(who) >= 0 {
		t.Error("a guest is still seated")
	}
	e.refused(e.Sit(who, 5, false, e.now), "guest")
}

func TestKickedMidHand(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	who := e.turn()
	e.act(poker.Raise, 200)
	e.Remove(who, e.now)
	if p := e.Hand.Players[e.seatOf(who)]; !p.Folded || p.In != 200 {
		t.Errorf("%+v should have folded and left the chips", p)
	}
	e.foldOut()
	e.wait(5 * time.Second)
	// The big blind matched 10 of it, and the rest was called by nobody.
	if e.seatOf(who) >= 0 || e.Session.Players[who].Chips != 990 {
		t.Errorf("seat %d with %d chips", e.seatOf(who), e.Session.Players[who].Chips)
	}
}

func TestTheRoomIsDeletedMidHand(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	e.foldOut()
	e.wait(5 * time.Second)
	e.act(poker.Raise, 500)
	e.Records = nil
	e.Close(e.now)
	if e.playing() || e.Session != nil || len(e.Records) != 1 {
		t.Fatalf("session %+v, %d records", e.Session, len(e.Records))
	}
	s := e.Records[0].Session
	if s.Ended.IsZero() || s.Hands != 1 || e.Records[0].Hand != nil || s.Players[0].Chips+s.Players[1].Chips != 2000 {
		t.Errorf("recorded %+v", e.Records[0])
	}
	if w := e.Wake(); !w.IsZero() {
		t.Errorf("a closed table still wants waking at %v", w)
	}
}

func TestLateAndRepeatedMoves(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	who, number, turn := e.turn(), e.Number, e.Turn
	call := poker.Action{Kind: poker.Call}
	e.ok(e.Act(who, number, turn, call, e.now))
	for name, err := range map[string]error{
		"again":        e.Act(who, number, turn, call, e.now),
		"an old hand":  e.Act(e.turn(), number-1, e.Turn, call, e.now),
		"a later turn": e.Act(e.turn(), number, e.Turn+1, call, e.now),
	} {
		if !errors.Is(err, errStale) {
			t.Errorf("%s: %v", name, err)
		}
	}
	// The last call of a round, sent twice, doesn't count for the next round.
	e.act(poker.Call)
	last, turn := e.turn(), e.Turn
	e.ok(e.Act(last, number, turn, poker.Action{Kind: poker.Check}, e.now))
	if err := e.Act(last, number, turn, poker.Action{Kind: poker.Check}, e.now); !errors.Is(err, errStale) {
		t.Errorf("the last move of a round, twice: %v", err)
	}
	e.wait(time.Second)
	e.refused(e.Act("nobody", number, e.Turn, call, e.now), "seat")
	e.refused(e.Act(other(e, e.turn()), number, e.Turn, call, e.now), "turn")

	// Half a second late is still in time; over a second isn't.
	late, turn := e.turn(), e.Turn
	e.now = e.now.Add(90*time.Second + 500*time.Millisecond)
	e.ok(e.Act(late, number, turn, poker.Action{Kind: poker.Check}, e.now))
	late, turn = e.turn(), e.Turn
	e.now = e.now.Add(92 * time.Second)
	if err := e.Act(late, number, turn, poker.Action{Kind: poker.Check}, e.now); !errors.Is(err, errStale) {
		t.Errorf("two seconds late: %v", err)
	}
}

func other(e *evening, not string) string {
	for _, p := range e.Hand.Players {
		if id := e.Seats[p.Seat].ID; id != not {
			return id
		}
	}
	return ""
}

func TestShowing(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	e.refused(e.Show("robin", e.Number, e.now), "show")
	e.foldOut()
	winner := e.Seats[e.Hand.Result.Pots[0].Wins[0].Seat].ID
	e.ok(e.Show(winner, e.Number, e.now))
	if !slices.Contains(e.Hand.Result.Shown, e.seatOf(winner)) {
		t.Error("nothing was shown")
	}
	// The record already made of this hand has to say so too.
	if r := e.Records[len(e.Records)-1]; r.Hand == nil || r.Hand.Number != 1 || !r.Hand.Players[e.seatOf(winner)].Shown {
		t.Errorf("recorded %+v", r)
	}
	if err := e.Show(winner, e.Number-1, e.now); !errors.Is(err, errStale) {
		t.Errorf("an old hand: %v", err)
	}
}

func TestSettingsWaitForTheNextHand(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha", "mei")
	s := Defaults()
	s.Small, s.Start = 10, 2000
	e.ok(e.Change(s))
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", 5, false, e.now))
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	if e.Hand.Stakes.Big != 20 || e.Session.Players["asha"].Taken != 2000 {
		t.Fatalf("changes before the first hand should count at once: %+v", e.Hand.Stakes)
	}
	s.Small, s.Seats = 25, 5
	e.refused(e.Change(s), "seat")
	s.Seats = 9
	e.ok(e.Change(s))
	s.Small = 0
	e.refused(e.Change(s), "settings")
	if e.Settings.Small != 10 || e.Next == nil {
		t.Fatal("settings changed during a hand")
	}
	e.foldOut()
	e.wait(5 * time.Second)
	if e.Hand.Stakes.Big != 50 || len(e.Seats) != 9 || e.Next != nil || e.Session.Players["asha"].Taken != 2000 {
		t.Errorf("stakes %+v with %d seats", e.Hand.Stakes, len(e.Seats))
	}
	s.Small, s.Seats = 25, 6
	e.ok(e.Change(s))
	e.ok(e.Sit("mei", 8, false, e.now)) // in a seat that is about to go
	e.foldOut()
	e.wait(5 * time.Second)
	if len(e.Seats) != 9 {
		t.Errorf("%d seats, and somebody in the ninth", len(e.Seats))
	}
}

// Evenings nobody thought of. After every step the chips must add up, and something must
// always be waited for.
func TestRandomEveningsAtTheTable(t *testing.T) {
	const evenings, parts = 1000, 6
	var hands atomic.Int64
	t.Run("evenings", func(t *testing.T) {
		for part := range parts {
			t.Run(fmt.Sprint(part), func(t *testing.T) {
				t.Parallel()
				for seed := part; seed < evenings; seed += parts {
					hands.Add(int64(randomEvening(t, uint64(seed))))
					if t.Failed() {
						t.Fatalf("seed %d", seed)
					}
				}
			})
		}
	})
	if n := hands.Load(); n < 5_000 {
		t.Errorf("only %d hands were played, so this proves little", n)
	}
}

// randomEvening returns how many hands were dealt.
func randomEvening(t *testing.T, seed uint64) int {
	rng := rand.New(rand.NewPCG(seed, 7))
	s := Defaults()
	s.Seats, s.Rebuys, s.Approve = 2+rng.IntN(8), rng.IntN(3) > 0, rng.IntN(4) == 0
	s.Start = []int{200, 1000}[rng.IntN(2)]
	names := []string{"a", "b", "c", "d", "e", "f", "g", "h", "i", "j"}
	e := newEvening(t, s, names...)
	e.source = rand.NewPCG(seed, 8)
	connected := map[string]int{}
	for _, n := range names {
		connected[n] = 1
	}
	for range 400 {
		who := names[rng.IntN(len(names))]
		switch roll := rng.IntN(100); {
		case roll < 60 && e.turn() != "":
			a := poker.Action{Kind: []poker.Kind{poker.Fold, poker.Check, poker.Call, poker.Call, poker.Raise, poker.AllIn}[rng.IntN(6)]}
			if o := e.Hand.Options(); a.Kind == poker.Raise && o.Max > 0 {
				a.To = o.Min + rng.IntN(o.Max-o.Min+1)
			} else if a.Kind == poker.Check && !o.Check {
				a.Kind = poker.Call
			}
			_ = e.Act(e.turn(), e.Number, e.Turn, a, e.now)
		case roll < 64:
			_ = e.Sit(who, rng.IntN(s.Seats+1)-1, rng.IntN(2) == 0, e.now)
		case roll < 66:
			_ = e.Stand(who, e.now)
		case roll < 69:
			_ = e.SitOut(who, rng.IntN(2) == 0, rng.IntN(2) == 0, e.now)
		case roll < 71:
			_ = e.TopUp(who, e.now)
		case roll < 72:
			_ = e.Show(who, e.Number, e.now)
		case roll < 73 && connected[who] > 0:
			connected[who]--
			e.Depart(who, e.now)
		case roll < 76 && connected[who] < 2:
			connected[who]++
			e.Arrive(Person{ID: who, Name: who}, domain.RoleMember, e.now)
		case roll < 82:
			do := []string{"start", "start", "start", "pause", "approve", "decline", "end"}[rng.IntN(7)]
			if do == "end" && rng.IntN(10) > 0 {
				do = "start"
			}
			_ = e.Host("a", HostCommand{Do: do, User: who}, e.now)
		case roll < 83 && who != "a":
			e.Remove(who, e.now)
			connected[who] = 0
		case roll < 84:
			next := s
			next.Seats, next.Small = 2+rng.IntN(8), 1+rng.IntN(5)
			_ = e.Change(next)
		case roll < 99:
			e.wait(time.Duration(rng.IntN(4000)) * time.Millisecond)
		case rng.IntN(3) > 0:
			e.wait(time.Duration(rng.IntN(12)) * time.Minute)
		case rng.IntN(4) == 0:
			e.Cancel(e.now)
		default:
			e.restart(time.Duration(rng.IntN(300)) * time.Second)
			for i, n := range names {
				connected[n] = 0
				if i == 0 || rng.IntN(5) > 0 {
					connected[n] = 1
					e.back(n)
				}
			}
			e.SetRole("a", domain.RoleOwner)
		}
		e.Advance(e.now)
		checkTable(t, e)
		if t.Failed() {
			break
		}
	}
	return e.Number
}

func checkTable(t *testing.T, e *evening) {
	t.Helper()
	seen := map[string]bool{}
	for i, s := range e.Seats {
		if s == nil {
			continue
		}
		if seen[s.ID] {
			t.Errorf("%s sits twice", s.ID)
		}
		seen[s.ID] = true
		if e.Session != nil && e.Session.Players[s.ID] == nil {
			t.Errorf("%s in seat %d has no chips of any kind", s.ID, i)
		}
	}
	for _, w := range e.Queue {
		if seen[w.ID] {
			t.Errorf("%s sits and waits for a seat", w.ID)
		}
		seen[w.ID] = true
	}
	if e.Session != nil {
		taken, chips := 0, 0
		for id, p := range e.Session.Players {
			taken += p.Taken
			if p.Chips < 0 {
				t.Errorf("%s has %d chips", id, p.Chips)
			}
			if !e.playing() || !e.inHand(id) {
				chips += p.Chips
			}
		}
		if e.playing() {
			for _, p := range e.Hand.Players {
				chips += p.Stack + p.In
			}
		}
		if taken != chips {
			t.Errorf("%d chips were handed out and %d are there", taken, chips)
		}
	}
	w := e.Wake()
	if e.playing() && w.IsZero() {
		t.Errorf("a hand is running and nothing will happen")
	}
	if !w.IsZero() && w.Before(e.now) {
		t.Errorf("something was due at %v and it's %v", w, e.now)
	}
	if e.playing() && e.turn() == "" && e.Hand.Stage == poker.Betting {
		t.Errorf("nobody's turn")
	}
}

// The result of a hand stays up when play stops, and its seats can change hands meanwhile.
func TestAnotherPersonInTheSeat(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	folder := e.turn()
	e.foldOut()
	at := e.Hand.Result.Pots[0].Wins[0].Seat
	winner := e.Seats[at].ID
	e.ok(e.Host("robin", HostCommand{Do: "pause"}, e.now))
	e.ok(e.Stand(folder, e.now))
	e.ok(e.Stand(winner, e.now))
	e.wait(5 * time.Second)
	if e.Seats[at] != nil || e.Hand == nil {
		t.Fatal("the seat isn't free, or the result is gone")
	}

	// Somebody new in that seat can't turn up cards that were never theirs.
	e.Arrive(Person{ID: "tom", Name: "tom"}, domain.RoleMember, e.now)
	e.ok(e.Sit("tom", at, false, e.now))
	e.refused(e.Show("tom", e.Number, e.now), "show")
	if slices.Contains(e.Hand.Result.Shown, at) {
		t.Error("somebody else's cards were turned up")
	}
	// Whoever they belong to still can, sitting elsewhere, and it is written down as theirs.
	e.ok(e.Sit(winner, 5, false, e.now))
	e.ok(e.Show(winner, e.Number, e.now))
	r := e.Records[len(e.Records)-1].Hand
	if r == nil || r.Players[at].User != winner || !r.Players[at].Shown {
		t.Errorf("recorded %+v", r)
	}
}
