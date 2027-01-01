package poker

import (
	"reflect"
	"strconv"
	"strings"
	"testing"
)

const rich = 100_000

// dealt starts a hand. Players sit at 0, 1, 2… with these stacks, the last one has the
// button, and 0 and 1 the blinds, so that after the flop they act in the order 0, 1, 2…
// With two players, 1 is the button and small blind.
func dealt(t *testing.T, s Stakes, stacks ...int) Hand {
	t.Helper()
	return dealtCards(t, s, nil, "", stacks...)
}

// dealtCards is the same with chosen cards: each player's two, then the board.
func dealtCards(t *testing.T, s Stakes, holes []string, board string, stacks ...int) Hand {
	t.Helper()
	n := len(stacks)
	at := Positions{Button: n - 1, Small: 0, Big: 1}
	if n == 2 {
		at = Positions{Button: 1, Small: 1, Big: 0}
	}
	var entries []Entry
	for seat, stack := range stacks {
		entries = append(entries, Entry{Seat: seat, Stack: stack})
	}
	h, err := Deal(s, at, entries, stacked(t, strings.Join(append(holes, board), " ")))
	if err != nil {
		t.Fatal(err)
	}
	return h
}

// stacked puts these cards on top of the deck. Cards go out from the left of the button,
// which is seat 0 in the hands above.
func stacked(t *testing.T, top string) Deck {
	t.Helper()
	var d Deck
	used := map[Card]bool{}
	n := 0
	for _, c := range cards(t, strings.TrimSpace(top)) {
		if used[c] {
			t.Fatalf("%v is in the deck twice", c)
		}
		d[n], used[c] = c, true
		n++
	}
	for c := Card(0); c < 52; c++ {
		if !used[c] {
			d[n] = c
			n++
		}
	}
	return d
}

// play makes moves like "2 raise 300, 0 fold, next, 1 check". It fails the test if one
// is refused or made by somebody whose turn it isn't.
func play(t *testing.T, h Hand, moves string) Hand {
	t.Helper()
	for _, m := range strings.Split(moves, ", ") {
		w := strings.Fields(m)
		if w[0] == "next" {
			if h.Stage != Dealing {
				t.Fatalf("nothing to deal at %q: %s, turn %d", m, h.Stage, h.Turn)
			}
			h = h.Next()
			continue
		}
		seat, _ := strconv.Atoi(w[0])
		a := Action{Kind: Kind(w[1])}
		if len(w) == 3 {
			a.To, _ = strconv.Atoi(w[2])
		}
		got, err := h.Act(seat, a)
		if err != nil {
			t.Fatalf("%q was refused: %v", m, err)
		}
		h = got
	}
	return h
}

func player(h Hand, seat int) Player {
	for _, p := range h.Players {
		if p.Seat == seat {
			return p
		}
	}
	return Player{}
}

func stacksOf(h Hand) []int {
	var out []int
	for _, p := range h.Players {
		out = append(out, p.Stack)
	}
	return out
}

func TestDealing(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10, Ante: 2}, []string{"As Ad", "Ks Kd", "Qs Qd", "Js Jd"}, "", 1000, 1000, 1000, 1000)
	if want := []int{993, 988, 998, 998}; !reflect.DeepEqual(stacksOf(h), want) {
		t.Errorf("stacks %v, want %v", stacksOf(h), want)
	}
	if h.Turn != 2 || h.Bet != 10 || h.Raise != 10 || h.Street != Preflop || h.Stage != Betting {
		t.Errorf("turn %d, bet %d, raise %d, %s, %s", h.Turn, h.Bet, h.Raise, h.Street, h.Stage)
	}
	if p := player(h, 1); p.Bet != 10 || p.In != 12 || p.Start != 1000 {
		t.Errorf("the big blind: %+v", p)
	}
	var kinds []string
	for _, m := range h.Moves {
		kinds = append(kinds, strconv.Itoa(m.Seat)+" "+string(m.Kind)+" "+strconv.Itoa(m.Amount))
	}
	if got := strings.Join(kinds, ", "); got != "0 ante 2, 1 ante 2, 2 ante 2, 3 ante 2, 0 small 5, 1 big 10" {
		t.Errorf("moves: %s", got)
	}
}

func TestPostsAndAnEmptySmallBlindSeat(t *testing.T) {
	entries := []Entry{{Seat: 5, Stack: 500, Posts: true}, {Seat: 1, Stack: 500}, {Seat: 3, Stack: 500}}
	h, err := Deal(Stakes{Small: 5, Big: 10}, Positions{Button: 1, Small: 2, Big: 3}, entries, stacked(t, ""))
	if err != nil {
		t.Fatal(err)
	}
	if want := []int{500, 490, 490}; !reflect.DeepEqual(stacksOf(h), want) {
		t.Errorf("stacks %v, want %v", stacksOf(h), want)
	}
	if h.Turn != 5 {
		t.Errorf("turn %d, want 5", h.Turn)
	}
	// They have paid already, so they may check, or raise.
	if o := h.Options(); !o.Check || o.Min != 20 {
		t.Errorf("whoever posted may %+v", o)
	}
}

func TestSomebodyJoiningOnTheSmallBlindsSeatPaysThePostInstead(t *testing.T) {
	entries := []Entry{{Seat: 0, Stack: 500}, {Seat: 1, Stack: 500, Posts: true}, {Seat: 2, Stack: 500}}
	h, err := Deal(Stakes{Small: 5, Big: 10}, Positions{Button: 0, Small: 1, Big: 2}, entries, stacked(t, ""))
	if err != nil {
		t.Fatal(err)
	}
	if want := []int{500, 490, 490}; !reflect.DeepEqual(stacksOf(h), want) || h.Moves[0].Kind != Post {
		t.Errorf("stacks %v, want %v; first move %+v", stacksOf(h), want, h.Moves[0])
	}
}

func TestTwoPlayers(t *testing.T) {
	h := dealt(t, Stakes{Small: 5, Big: 10}, 100, 100)
	if h.Turn != 1 || player(h, 1).Bet != 5 {
		t.Fatalf("turn %d, the button has bet %d", h.Turn, player(h, 1).Bet)
	}
	h = play(t, h, "1 call, 0 check, next")
	if h.Turn != 0 {
		t.Errorf("after the flop it is seat %d's turn, want the big blind's", h.Turn)
	}
}

func TestDealRefusesNonsense(t *testing.T) {
	ok := []Entry{{Seat: 0, Stack: 10}, {Seat: 1, Stack: 10}}
	at := Positions{Button: 0, Small: 0, Big: 1}
	var ten []Entry
	for seat := range 10 {
		ten = append(ten, Entry{Seat: seat, Stack: 10})
	}
	for name, try := range map[string]struct {
		s  Stakes
		at Positions
		e  []Entry
	}{
		"one player":          {Stakes{Small: 1, Big: 2}, at, ok[1:]},
		"a seat twice":        {Stakes{Small: 1, Big: 2}, at, []Entry{ok[0], ok[1], ok[1]}},
		"no chips":            {Stakes{Small: 1, Big: 2}, at, []Entry{{Seat: 0}, ok[1]}},
		"no blinds":           {Stakes{}, at, ok},
		"a negative ante":     {Stakes{Small: 1, Big: 2, Ante: -1}, at, ok},
		"nobody is big blind": {Stakes{Small: 1, Big: 2}, Positions{Big: 7}, ok},
		"ten people":          {Stakes{Small: 1, Big: 2}, at, ten},
	} {
		if _, err := Deal(try.s, try.at, try.e, Deck{}); err == nil {
			t.Errorf("%s: dealt anyway", name)
		}
	}
}

func TestBlindsThatPutSomebodyAllIn(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	// The big blind has 3 chips, but it is still 10 to call.
	h := dealt(t, s, 1000, 3, 1000)
	if o := h.Options(); h.Turn != 2 || o.Call != 10 || o.Min != 20 {
		t.Errorf("turn %d with %+v", h.Turn, o)
	}
	// Everyone folds to the small blind, who has more in than the big blind could pay.
	h = play(t, h, "2 fold")
	if h.Stage != Dealing || !h.FaceUp || h.Returned == nil || *h.Returned != (Win{Seat: 0, Amount: 2}) {
		t.Errorf("%s, face up %v, returned %+v", h.Stage, h.FaceUp, h.Returned)
	}

	// An ante bigger than the stack.
	h = dealt(t, Stakes{Small: 5, Big: 10, Ante: 10}, 1000, 1000, 4)
	if p := player(h, 2); p.Stack != 0 || p.In != 4 || h.Turn != 0 {
		t.Errorf("%+v, turn %d", p, h.Turn)
	}

	// Nobody has a chip left after the blinds, so nobody is asked anything.
	h = dealt(t, s, 5, 10)
	if h.Turn != -1 || h.Stage != Dealing || !h.FaceUp {
		t.Errorf("turn %d, %s, face up %v", h.Turn, h.Stage, h.FaceUp)
	}
}

func TestARoundEndsWhenEveryoneHasMatched(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, rich, rich, rich), "2 call, 0 call")
	if o := h.Options(); h.Turn != 1 || !o.Check || o.Min != 20 {
		t.Fatalf("the big blind may not raise: turn %d, %+v", h.Turn, o)
	}
	h = play(t, h, "1 check")
	if h.Turn != -1 || h.Stage != Dealing || len(h.Board) != 0 {
		t.Fatalf("turn %d, %s, board %v", h.Turn, h.Stage, h.Board)
	}
	h = play(t, h, "next")
	if h.Turn != 0 || h.Street != Flop || len(h.Board) != 3 || h.Bet != 0 || player(h, 0).Bet != 0 {
		t.Errorf("turn %d, %s, board %v, bet %d", h.Turn, h.Street, h.Board, h.Bet)
	}
	h = play(t, h, "0 check, 1 bet 10, 2 raise 20, 0 fold, 1 call, next, 1 check, 2 check, next, 1 check, 2 check")
	if h.Street != River || len(h.Board) != 5 || h.Stage != Dealing {
		t.Errorf("%s, board %v, %s", h.Street, h.Board, h.Stage)
	}
	if h = h.Next(); h.Stage != Over || h.Next().Stage != Over {
		t.Errorf("after the river: %s", h.Stage)
	}
}

func TestMovesDontTouchTheHandTheyWereMadeIn(t *testing.T) {
	before := dealt(t, Stakes{Small: 5, Big: 10}, rich, rich, rich)
	copied := before.clone()
	after := play(t, before, "2 raise 40, 0 call, 1 fold, next, 0 check")
	if !reflect.DeepEqual(before, copied) {
		t.Error("the first hand changed")
	}
	if reflect.DeepEqual(after, before) {
		t.Error("nothing happened")
	}
}
