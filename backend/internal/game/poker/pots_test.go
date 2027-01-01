package poker

import (
	"reflect"
	"testing"
)

const dull = "2c 7d 9h Th 4c" // a board that helps nobody below

func wins(h Hand) [][]Win {
	var out [][]Win
	for _, p := range h.Result.Pots {
		out = append(out, p.Wins)
	}
	return out
}

func TestSidePots(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	h := dealtCards(t, s, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, 300, 500)
	h = play(t, h, "2 all-in, 0 all-in, 1 all-in")
	if h.Returned == nil || *h.Returned != (Win{Seat: 2, Amount: 200}) {
		t.Errorf("returned %+v", h.Returned)
	}
	pots := h.Pots()
	if len(pots) != 2 || pots[0].Amount != 300 || pots[1].Amount != 400 ||
		!reflect.DeepEqual(pots[0].Seats, []int{0, 1, 2}) || !reflect.DeepEqual(pots[1].Seats, []int{1, 2}) {
		t.Errorf("pots %+v", pots)
	}
	h = play(t, h, "next, next, next, next")
	if want := [][]Win{{{0, 300}}, {{1, 400}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("won %+v, want %+v", wins(h), want)
	}
	if h.Result.Pots[0].Name != "Pair of aces" || h.Result.Pots[1].Name != "Pair of kings" {
		t.Errorf("won with %q and %q", h.Result.Pots[0].Name, h.Result.Pots[1].Name)
	}
	if want := []int{300, 400, 200}; !reflect.DeepEqual(stacksOf(h), want) {
		t.Errorf("stacks %v, want %v", stacksOf(h), want)
	}
}

func TestFoldedChipsStayInWithoutAPotOfTheirOwn(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd", "Js Jd"}, dull, rich, rich, rich, rich)
	h = play(t, h, "2 raise 60, 3 call, 0 call, 1 call, next, 0 bet 100, 1 call, 2 fold, 3 fold")
	if pots := h.Pots(); len(pots) != 1 || pots[0].Amount != 440 || !reflect.DeepEqual(pots[0].Seats, []int{0, 1}) {
		t.Errorf("pots %+v", pots)
	}
	// While people still have to match a bet it is one pot too.
	h = play(t, h, "next, 0 bet 200")
	if pots := h.Pots(); len(pots) != 1 || pots[0].Amount != 640 {
		t.Errorf("in the middle of a round: %+v", pots)
	}
}

func TestOddChips(t *testing.T) {
	s := Stakes{Small: 1, Big: 2}
	// 25 between seats 1 and 2. Seat 2 has the button, so 1 is the first left of it.
	same := []string{"3c 5c", "As Kd", "Ac Kh"}
	h := dealtCards(t, s, same, "Ah 7d 9h Js 4c", 5, 100, 100)
	h = play(t, h, "2 raise 10, 0 all-in, 1 call, next, 1 check, 2 check, next, 1 check, 2 check, next, 1 check, 2 check, next")
	if want := [][]Win{{{1, 8}, {2, 7}}, {{1, 5}, {2, 5}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("15 and 10 between two: %+v", wins(h))
	}
	// 20 between three, with two odd chips: left of the button first.
	board := "Ts Jd Qc Kh Ad"
	h = dealtCards(t, Stakes{Small: 1, Big: 2}, []string{"3c 5c", "2s 2d", "2h 2c", "4s 4d"}, board, 2, rich, rich, rich)
	h = play(t, h, "2 raise 6, 3 call, 0 fold, 1 call, next, 1 check, 2 check, 3 check, next, 1 check, 2 check, 3 check, next, 1 check, 2 check, 3 check, next")
	if want := [][]Win{{{1, 7}, {2, 6}, {3, 6}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("19 between three: %+v", wins(h))
	}
	h = dealtCards(t, Stakes{Small: 1, Big: 2}, []string{"3c 5c", "2s 2d", "2h 2c", "4s 4d", "6s 6d"}, board, rich, rich, rich, rich, rich)
	h = play(t, h, "2 raise 6, 3 call, 4 fold, 0 raise 10, 1 call, 2 fold, 3 call, next, 0 bet 2, 1 call, 3 fold, next, 0 check, 1 check, next, 0 check, 1 check, next")
	if want := [][]Win{{{0, 20}, {1, 20}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("40 between two: %+v", wins(h))
	}
}

func TestTheButtonIsLastInLineForTheOddChip(t *testing.T) {
	// Seat 3 has the button and ties with seat 0, who sits left of it.
	h := dealtCards(t, Stakes{Small: 1, Big: 2}, []string{"As Kd", "3c 5c", "6s 6d", "Ac Kh"}, "Ah 7d 9h Js 4c", rich, rich, rich, rich)
	h = play(t, h, "2 fold, 3 raise 11, 0 call, 1 call, next, 0 check, 1 check, 3 check, next, 0 check, 1 check, 3 check, next, 0 check, 1 check, 3 check, next")
	if want := [][]Win{{{0, 17}, {3, 16}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("33 between two: %+v", wins(h))
	}
}

func TestEverybodyFolds(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, rich, rich, rich), "2 raise 100, 0 fold, 1 fold")
	if h.Stage != Over || h.Turn != -1 || h.FaceUp {
		t.Fatalf("%s, turn %d, face up %v", h.Stage, h.Turn, h.FaceUp)
	}
	if h.Returned == nil || *h.Returned != (Win{Seat: 2, Amount: 90}) {
		t.Errorf("returned %+v", h.Returned)
	}
	if want := [][]Win{{{2, 25}}}; !reflect.DeepEqual(wins(h), want) || len(h.Result.Shown) != 0 || h.Result.Pots[0].Name != "" {
		t.Errorf("won %+v, shown %v, with %q", wins(h), h.Result.Shown, h.Result.Pots[0].Name)
	}
	if p := player(h, 2); p.Stack != rich+15 || p.Bet != 0 {
		t.Errorf("the winner has %+v", p)
	}
	shown, err := h.Show(2)
	if err != nil || !reflect.DeepEqual(shown.Result.Shown, []int{2}) || len(h.Result.Shown) != 0 {
		t.Errorf("showing anyway: %v, %v, before %v", shown.Result.Shown, err, h.Result.Shown)
	}
	for seat, why := range map[int]string{0: "somebody who folded", 5: "somebody who isn't there"} {
		if _, err := h.Show(seat); err == nil {
			t.Errorf("%s could show", why)
		}
	}
	if _, err := shown.Show(2); err == nil {
		t.Error("the same hand was shown twice")
	}
	if _, err := dealt(t, Stakes{Small: 5, Big: 10}, rich, rich).Show(0); err == nil {
		t.Error("a hand was shown while it was being played")
	}
}

func TestWhoShows(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	holes := []string{"8s 8d", "As Ad", "Ks Kd", "Qs Qd"}
	toRiver := "2 call, 3 call, 0 call, 1 check, next, 0 check, 1 check, 2 check, 3 check, next, 0 check, 1 check, 2 check, 3 check, next, "
	for _, c := range []struct {
		name, moves, board string
		want               []int
	}{
		{"whoever bet last, even when they lose", "0 check, 1 check, 2 check, 3 bet 50, 0 call, 1 call, 2 call, next", dull, []int{3, 1}},
		{"whoever raised last", "0 bet 20, 1 call, 2 raise 90, 3 call, 0 call, 1 call, next", dull, []int{2, 1}},
		{"the first left of the button when nobody bet", "0 check, 1 check, 2 check, 3 check, next", dull, []int{0, 1}},
		{"only the winner when they are first", "0 fold, 1 check, 2 check, 3 check, next", dull, []int{1}},
		{"everybody who ties", "0 fold, 1 check, 2 check, 3 bet 50, 1 call, 2 call, next", "Ts Jd Qc Kh Ac", []int{3, 1, 2}},
	} {
		h := play(t, dealtCards(t, s, holes, c.board, rich, rich, rich, rich), toRiver+c.moves)
		if !reflect.DeepEqual(h.Result.Shown, c.want) {
			t.Errorf("%s: shown %v, want %v", c.name, h.Result.Shown, c.want)
		}
	}
}

// Rule 17: cards go face up as soon as nobody can bet any more, not before.
func TestFaceUpWhenTheBettingIsOver(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	// Example 1: two players, all in on the turn.
	h := play(t, dealt(t, s, 300, 500), "1 call, 0 check, next, 0 check, 1 check, next, 0 all-in")
	if h.FaceUp {
		t.Error("face up before the call")
	}
	h = play(t, h, "1 call")
	if !h.FaceUp || h.Stage != Dealing || len(h.Board) != 4 {
		t.Errorf("after the call: face up %v, %s, board %v", h.FaceUp, h.Stage, h.Board)
	}
	if h = play(t, h, "next"); len(h.Board) != 5 || h.Stage != Dealing {
		t.Errorf("the river: %v, %s", h.Board, h.Stage)
	}
	if h = play(t, h, "next"); h.Stage != Over || len(h.Result.Shown) != 2 {
		t.Errorf("the end: %s, %+v", h.Stage, h.Result)
	}

	// Example 2: three players, and two of them can still bet.
	h = play(t, dealt(t, s, 100, 500, 900), "2 raise 100, 0 call, 1 call, next, 1 check, 2 check, next")
	if h.FaceUp || h.Turn != 1 {
		t.Errorf("face up %v with two players betting, turn %d", h.FaceUp, h.Turn)
	}
	h = play(t, h, "1 all-in, 2 call")
	if !h.FaceUp || len(h.Board) != 4 {
		t.Errorf("after the second all-in: face up %v, board %v", h.FaceUp, h.Board)
	}
}

func TestEveryHandIsShownWhenSomebodyIsAllIn(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, rich, rich)
	h = play(t, h, "2 raise 100, 0 call, 1 call, next, 1 check, 2 check, next, 1 check, 2 check, next, 1 check, 2 check, next")
	if !reflect.DeepEqual(h.Result.Shown, []int{0, 1, 2}) {
		t.Errorf("shown %v", h.Result.Shown)
	}
}

func TestLeaving(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	start := dealtCards(t, s, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, rich, rich)

	if h := start.Leave(2); !player(h, 2).Folded || h.Turn != 0 || player(start, 2).Folded {
		t.Errorf("on their turn: %+v, turn %d", player(h, 2), h.Turn)
	}
	if h := start.Leave(1); !player(h, 1).Folded || h.Turn != 2 || h.Stage != Betting {
		t.Errorf("out of turn: %+v, turn %d, %s", player(h, 1), h.Turn, h.Stage)
	}
	if h := start.Leave(1).Leave(0); h.Stage != Over || !reflect.DeepEqual(wins(h), [][]Win{{{2, 15}}}) {
		t.Errorf("everybody but one: %s, %+v", h.Stage, h.Result)
	}
	if h := start.Leave(7); !reflect.DeepEqual(h, start) {
		t.Error("somebody who isn't in the hand changed it")
	}

	// A bet left behind still has to be matched.
	h := play(t, start, "2 raise 50").Leave(2)
	if o := h.Options(); h.Turn != 0 || o.Call != 45 {
		t.Errorf("after the raiser left: turn %d, %+v", h.Turn, o)
	}

	// All in, they have no more to decide: their hand plays on, and can win.
	h = play(t, start, "2 raise 100, 0 call").Leave(0)
	if player(h, 0).Folded {
		t.Fatal("somebody all in folded by leaving")
	}
	h = play(t, h, "1 call, next, 1 check, 2 check, next, 1 check, 2 check, next, 1 check, 2 check, next")
	if player(h, 0).Stack != 300 {
		t.Errorf("they won %d", player(h, 0).Stack)
	}

	// The only one who could still bet leaves while the others are all in: once it has
	// been matched, their hand is face up and plays on as well.
	h = play(t, dealtCards(t, s, []string{"Qs Qd", "As Ad"}, dull, 100, 500), "1 raise 100, 0 call")
	if h = h.Leave(1); player(h, 1).Folded || !h.FaceUp {
		t.Errorf("after the betting was over: %+v", player(h, 1))
	}

	// With the turn elsewhere, leaving can end the betting.
	h = play(t, dealt(t, s, 100, rich, rich), "2 raise 200, 0 all-in").Leave(2)
	if h.Turn != 1 || h.Options().Call != 90 {
		t.Errorf("only the all-in is left to match: turn %d, %+v", h.Turn, h.Options())
	}
	// What the raiser bet above the all-in is for the one who could have matched it, and
	// not for the all-in, who wins the rest.
	h = play(t, dealtCards(t, s, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, rich, rich), "2 raise 200, 0 all-in").Leave(2)
	h = play(t, h, "1 call, next, next, next, next")
	if want := [][]Win{{{0, 300}}, {{1, 100}}}; !reflect.DeepEqual(wins(h), want) {
		t.Errorf("won %+v, want %+v", wins(h), want)
	}
	h = play(t, dealt(t, s, 100, rich, rich), "2 raise 100, 0 call, 1 call, next").Leave(2)
	if h.Turn != -1 || !h.FaceUp {
		t.Errorf("nobody left to bet against: turn %d, face up %v", h.Turn, h.FaceUp)
	}

	// Between two rounds.
	h = play(t, dealt(t, s, rich, rich, rich), "2 call, 0 call, 1 check").Leave(0)
	if h.Stage != Dealing || h.Next().Turn != 1 {
		t.Errorf("between rounds: %s, then turn %d", h.Stage, h.Next().Turn)
	}
}

func TestLeavingAroundTheShowdown(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	toRiver := "2 call, 0 call, 1 check, next, 0 check, 1 check, 2 check, next, 0 check, 1 check, 2 check, next, "
	h := dealtCards(t, s, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, rich, rich, rich)
	// The last one to bet has gone, so the first left of the button shows first.
	left := play(t, h, toRiver+"0 check, 1 check, 2 bet 50, 0 call").Leave(2)
	left = play(t, left, "1 call, next")
	if !reflect.DeepEqual(left.Result.Shown, []int{0}) {
		t.Errorf("shown %v", left.Result.Shown)
	}
	// All the betting is done: leaving doesn't throw the hand away any more.
	done := play(t, h, toRiver+"0 check, 1 check, 2 check").Leave(0)
	if player(done, 0).Folded || done.Next().Result.Pots[0].Wins[0].Seat != 0 {
		t.Errorf("before the showdown: %+v", player(done, 0))
	}
	over := done.Next()
	if !reflect.DeepEqual(over.Leave(0), over) {
		t.Error("leaving changed a hand that was over")
	}
}
