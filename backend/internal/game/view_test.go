package game

import (
	"encoding/json"
	"math/rand/v2"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
)

var cardName = regexp.MustCompile(`"([2-9TJQKA][cdhs])"`)

// checkCards looks for cards in what somebody is sent that they may not see.
func checkCards(t *testing.T, e *evening, user string) {
	t.Helper()
	b, err := json.Marshal(e.View(user, e.now))
	if err != nil {
		t.Fatal(err)
	}
	may := map[string]bool{}
	if e.Hand != nil {
		for _, c := range e.Hand.Board {
			may[c.String()] = true
		}
		for _, p := range e.Hand.Players {
			mine := e.Dealt[p.Seat].ID == user
			faceUp := e.Hand.FaceUp && !p.Folded || e.Hand.Result != nil && slices.Contains(e.Hand.Result.Shown, p.Seat)
			if !mine && !faceUp {
				continue
			}
			for _, c := range e.Hand.Hole(p.Seat) {
				may[c.String()] = true
				if !strings.Contains(string(b), `"`+c.String()+`"`) {
					t.Errorf("%s isn't sent %v, which they may see", user, c)
				}
			}
		}
	}
	for _, m := range cardName.FindAllStringSubmatch(string(b), -1) {
		if !may[m[1]] {
			t.Errorf("%s is sent %s in %s", user, m[1], b)
			return
		}
	}
}

func TestNobodyIsSentACardTheyMayNotSee(t *testing.T) {
	names := []string{"robin", "asha", "mei", "tom", "ana"}
	everyone := append(slices.Clone(names), "watcher", "nobody")
	hands, shown := 0, 0
	for seed := range uint64(40) {
		rng := rand.New(rand.NewPCG(seed, 3))
		e := newEvening(t, Defaults(), append(slices.Clone(names), "watcher")...)
		e.source = rand.NewPCG(seed, 4)
		for i, n := range names {
			e.ok(e.Sit(n, i, true, e.now))
		}
		e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
		for e.Number < 6 {
			switch roll := rng.IntN(20); {
			case roll == 0:
				_ = e.Stand(names[rng.IntN(len(names))], e.now)
			case roll == 1:
				_ = e.Sit(names[rng.IntN(len(names))], rng.IntN(6), true, e.now)
			case e.turn() == "":
				if e.Show(names[rng.IntN(len(names))], e.Number, e.now) == nil {
					shown++
				}
				e.wait(time.Duration(rng.IntN(4000)) * time.Millisecond)
			default:
				kinds := []poker.Kind{poker.Fold, poker.Check, poker.Call, poker.Call, poker.Call, poker.AllIn}
				_ = e.Act(e.turn(), e.Number, e.Turn, poker.Action{Kind: kinds[rng.IntN(6)]}, e.now)
			}
			e.Advance(e.now)
			for _, n := range names {
				_ = e.TopUp(n, e.now)
			}
			for _, n := range everyone {
				checkCards(t, e, n)
			}
			if t.Failed() {
				t.Fatalf("seed %d", seed)
			}
		}
		hands += e.Number
	}
	if hands < 200 || shown < 20 {
		t.Errorf("only %d hands and %d shown", hands, shown)
	}
}

func TestTheNewPersonInASeatSeesNoOldCards(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	gone := e.turn()
	at := e.seatOf(gone)
	e.foldOut()
	e.ok(e.Host("robin", HostCommand{Do: "pause"}, e.now))
	e.ok(e.Stand(gone, e.now))
	e.wait(5 * time.Second)
	e.Arrive(Person{ID: "tom", Name: "tom"}, domain.RoleMember, e.now)
	e.ok(e.Sit("tom", at, false, e.now))
	checkCards(t, e, "tom")
	checkCards(t, e, gone)
	if s := e.View("tom", e.now); len(s.Hand.Cards) != 0 || s.Me.CanShow {
		t.Errorf("tom sees %+v", s.Hand.Cards)
	}
}

func TestOnlyThePlayerToActGetsOptions(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	for _, name := range []string{"robin", "asha", "mei", "nobody"} {
		s := e.View(name, e.now)
		if (s.Me.Options != nil) != (name == e.turn()) {
			t.Errorf("%s has options %+v on %s's turn", name, s.Me.Options, e.turn())
		}
		if s.Hand.Actor != e.Hand.Turn || s.Hand.Turn != e.Turn || s.Hand.Number != 1 {
			t.Errorf("hand %+v", s.Hand)
		}
	}
	if o := e.View(e.turn(), e.now).Me.Options; o.Call != 10 || o.Min != 20 || o.Max != 1000 {
		t.Errorf("options %+v", o)
	}
	e.foldOut()
	winner := e.Seats[e.Hand.Result.Pots[0].Wins[0].Seat].ID
	for _, name := range []string{"robin", "asha", "mei"} {
		if s := e.View(name, e.now); s.Me.Options != nil || s.Me.CanShow != (name == winner) {
			t.Errorf("%s after the hand: %+v", name, s.Me)
		}
	}
}

func TestWhatTheSeatsSay(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	raiser := e.turn()
	e.act(poker.Raise, 100)
	e.Depart("mei", e.now)
	e.Arrive(Person{ID: "tom", Name: "Tom", Avatar: "http://a/b.png"}, domain.RoleMember, e.now)
	s := e.View("tom", e.now)
	if len(s.Seats) != 6 || s.Seats[3] != nil || s.Watching != 1 || s.Me.Seat != AnySeat {
		t.Fatalf("seats %+v, %d watching, me %+v", s.Seats, s.Watching, s.Me)
	}
	if got := s.Seats[e.seatOf(raiser)]; got.Chips != 900 || got.ID != raiser {
		t.Errorf("raiser: %+v", got)
	}
	if s.Seats[2].Here || !s.Seats[0].Here {
		t.Errorf("who is here: %+v and %+v", s.Seats[0], s.Seats[2])
	}
	if len(s.Hand.Pots) != 1 || s.Hand.Pots[0].Amount != 115 {
		t.Errorf("pots %+v", s.Hand.Pots)
	}
	if s.Session == nil || len(s.Session.Players) != 3 || s.Session.Players[0].Taken != 1000 {
		t.Errorf("session %+v", s.Session)
	}
}

func TestHostsSeeWhoIsAsking(t *testing.T) {
	set := Defaults()
	set.Approve = true
	e := newEvening(t, set, "robin", "asha", "mei")
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", 1, false, e.now))
	if s := e.View("robin", e.now); len(s.Asking) != 1 || s.Asking[0].ID != "asha" || !s.Me.Host {
		t.Errorf("the host sees %+v, %+v", s.Asking, s.Me)
	}
	if s := e.View("asha", e.now); len(s.Asking) != 0 || !s.Me.Asking || s.Me.Host {
		t.Errorf("asha sees %+v, %+v", s.Asking, s.Me)
	}
	if s := e.View("mei", e.now); len(s.Asking) != 0 || s.Me.Asking {
		t.Errorf("mei sees %+v, %+v", s.Asking, s.Me)
	}
	// Robin has gone, and nobody else runs the table: nobody sitting, nobody standing in.
	e.ok(e.Stand("robin", e.now))
	e.Depart("robin", e.now)
	if s := e.View("asha", e.now); s.Me.StandsIn || len(s.Asking) != 0 {
		t.Errorf("asha stands in from nowhere: %+v", s.Me)
	}
}

func TestTheClockIsSentAsTimeLeft(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	e.wait(10 * time.Second)
	if c := e.View("asha", e.now).Clock; c == nil || c.Left != 20_000 || c.Bank != 60_000 || c.Seat != e.Hand.Turn {
		t.Fatalf("clock %+v", c)
	}
	e.wait(25 * time.Second)
	if c := e.View("asha", e.now).Clock; c.Left != 0 || c.Bank != 55_000 {
		t.Errorf("in the time bank: %+v", c)
	}
	e.foldOut()
	e.wait(time.Second)
	s := e.View("asha", e.now)
	if s.Clock != nil || s.NextHand == nil || *s.NextHand != 4000 || s.Waiting != "" {
		t.Errorf("between hands: clock %+v, next in %v, waiting for %q", s.Clock, s.NextHand, s.Waiting)
	}
	b, _ := json.Marshal(s)
	if regexp.MustCompile(`"20\d\d-\d\d-\d\dT`).Match(b) {
		t.Errorf("there is a time of day in %s", b)
	}
}

func TestWhatIsBeingWaitedFor(t *testing.T) {
	e := newEvening(t, Defaults(), "robin", "asha")
	check := func(want string, next bool) {
		t.Helper()
		if s := e.View("robin", e.now); s.Waiting != want || (s.NextHand != nil) != next {
			t.Errorf("waiting for %q, want %q, next hand in %v", s.Waiting, want, s.NextHand)
		}
	}
	check("players", false)
	e.ok(e.Sit("robin", 0, false, e.now))
	e.ok(e.Sit("asha", 1, false, e.now))
	check("host", false)
	e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
	check("", false)
	e.foldOut()
	check("", true)
	e.ok(e.Host("robin", HostCommand{Do: "pause"}, e.now))
	check("", false) // the result is still up, and there's nothing to wait for yet
	e.wait(5 * time.Second)
	check("host", false)
	e.ok(e.Stand("asha", e.now))
	check("players", false)
}

func TestListsAreNeverNull(t *testing.T) {
	e := newEvening(t, Defaults(), "robin")
	b, _ := json.Marshal(e.View("robin", e.now))
	for _, field := range []string{"seats", "queue", "asking"} {
		if !strings.Contains(string(b), `"`+field+`":[`) {
			t.Errorf("%s is no list in %s", field, b)
		}
	}
}
