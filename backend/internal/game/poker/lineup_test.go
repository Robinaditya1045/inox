package poker

import (
	"math/rand/v2"
	"reflect"
	"slices"
	"testing"
)

func in(seats ...int) []Sitter {
	var out []Sitter
	for _, s := range seats {
		out = append(out, Sitter{Seat: s, In: true})
	}
	return out
}

func next(t *testing.T, seats int, prev Positions, sitters []Sitter) Lineup {
	t.Helper()
	l, ok := NextLineup(seats, prev, sitters)
	if !ok {
		t.Fatal("no hand, want one")
	}
	return l
}

func TestTheFirstHand(t *testing.T) {
	l, ok := FirstLineup(6, 2, in(2, 3, 5))
	if want := (Positions{Button: 2, Small: 3, Big: 5}); !ok || l.Positions != want {
		t.Errorf("three players: got %+v, want %+v", l.Positions, want)
	}
	if !reflect.DeepEqual(l.Dealt, []int{2, 3, 5}) || l.Posts != nil {
		t.Errorf("dealt %v, posting %v", l.Dealt, l.Posts)
	}
	l, _ = FirstLineup(6, 4, in(2, 3, 5))
	if want := (Positions{Button: 5, Small: 2, Big: 3}); l.Positions != want {
		t.Errorf("an empty seat was given the button: got %+v, want %+v", l.Positions, want)
	}
	l, _ = FirstLineup(6, 1, in(1, 4))
	if want := (Positions{Button: 1, Small: 1, Big: 4}); l.Positions != want {
		t.Errorf("two players: got %+v, want %+v", l.Positions, want)
	}
	if _, ok := FirstLineup(6, 1, in(1)); ok {
		t.Error("one player alone was dealt a hand")
	}
}

func TestTheBlindsGoRound(t *testing.T) {
	at := Positions{Button: 0, Small: 2, Big: 4}
	for _, want := range []Positions{{2, 4, 0}, {4, 0, 2}, {0, 2, 4}, {2, 4, 0}} {
		l := next(t, 6, at, in(0, 2, 4))
		if l.Positions != want {
			t.Fatalf("after %+v: got %+v, want %+v", at, l.Positions, want)
		}
		at = l.Positions
	}
}

func TestSomebodyLeaves(t *testing.T) {
	prev := Positions{Button: 0, Small: 1, Big: 2}
	for _, c := range []struct {
		name string
		left []int
		want Positions
	}{
		{"the small blind, so the button is on an empty seat", []int{0, 2, 3, 4}, Positions{1, 2, 3}},
		{"the big blind, so nobody pays the small one", []int{0, 1, 3, 4}, Positions{1, 2, 3}},
		{"the button", []int{1, 2, 3, 4}, Positions{1, 2, 3}},
		{"the next big blind", []int{0, 1, 2, 4}, Positions{1, 2, 4}},
	} {
		if l := next(t, 6, prev, in(c.left...)); l.Positions != c.want {
			t.Errorf("%s: got %+v, want %+v", c.name, l.Positions, c.want)
		}
	}
	// The hand after the big blind left, the button is on that empty seat.
	l := next(t, 6, Positions{1, 2, 3}, in(0, 1, 3, 4))
	if want := (Positions{2, 3, 4}); l.Positions != want {
		t.Errorf("a hand later: got %+v, want %+v", l.Positions, want)
	}
}

// Rule 36-B, with its own seats: 9 is the button, 1 the small blind, 2 and 3 are empty,
// 4 is the big blind, and seat 1 goes out.
func TestADeadButtonMovesUpToTheBlinds(t *testing.T) {
	l := next(t, 9, Positions{Button: 9 - 1, Small: 1 - 1, Big: 4 - 1}, in(4, 5, 6, 7, 8, 3))
	if want := (Positions{Button: 3 - 1, Small: 4 - 1, Big: 5 - 1}); l.Positions != want {
		t.Errorf("got %+v, want %+v", l.Positions, want)
	}
}

func TestThreeBecomeTwo(t *testing.T) {
	prev := Positions{Button: 0, Small: 2, Big: 4}
	for _, c := range []struct {
		left []int
		want Positions
	}{
		{[]int{2, 4}, Positions{4, 4, 2}},
		{[]int{0, 4}, Positions{4, 4, 0}},
		{[]int{0, 2}, Positions{2, 2, 0}},
	} {
		if l := next(t, 6, prev, in(c.left...)); l.Positions != c.want {
			t.Errorf("%v are left: got %+v, want %+v", c.left, l.Positions, c.want)
		}
	}
}

func TestTwoBecomeThree(t *testing.T) {
	prev := Positions{Button: 1, Small: 1, Big: 4}
	for _, c := range []struct {
		name string
		seat int
		want Positions
	}{
		{"right after the big blind, who is big blind next", 5, Positions{1, 4, 5}},
		{"between the two, and gets the button", 3, Positions{3, 4, 1}},
		{"between the two with a gap, and the gap gets it", 2, Positions{3, 4, 1}},
	} {
		sitters := append(in(1, 4), Sitter{Seat: c.seat, In: true, Owes: true, Posts: true})
		if l := next(t, 6, prev, sitters); l.Positions != c.want || len(l.Dealt) != 3 {
			t.Errorf("%s: got %+v with %v, want %+v", c.name, l.Positions, l.Dealt, c.want)
		}
	}
}

// Seat 5 paid the big blind, sat out one hand that the others played as two, and is back.
func TestSomebodyBackInTimeGetsTheButton(t *testing.T) {
	l := next(t, 7, Positions{Button: 3, Small: 3, Big: 1}, in(1, 2, 3, 5))
	if want := (Positions{Button: 5, Small: 1, Big: 2}); l.Positions != want {
		t.Errorf("got %+v, want %+v", l.Positions, want)
	}
}

func TestANewPlayerWaitsOrPosts(t *testing.T) {
	prev := Positions{Button: 0, Small: 1, Big: 2}
	waiting := append(in(0, 1, 2, 3), Sitter{Seat: 5, In: true, Owes: true})

	l := next(t, 6, prev, waiting)
	if !reflect.DeepEqual(l.Dealt, []int{0, 1, 2, 3}) {
		t.Errorf("someone waiting for the blind was dealt in: %v", l.Dealt)
	}
	l = next(t, 6, l.Positions, waiting)
	if l.Big != 5 || !slices.Contains(l.Dealt, 5) || l.Posts != nil {
		t.Errorf("the blind reached them: got %+v, dealt %v, posting %v", l.Positions, l.Dealt, l.Posts)
	}

	waiting[4].Posts = true
	l = next(t, 6, prev, waiting)
	if !slices.Contains(l.Dealt, 5) || !reflect.DeepEqual(l.Posts, []int{5}) {
		t.Errorf("they posted: dealt %v, posting %v", l.Dealt, l.Posts)
	}
	l = next(t, 6, Positions{Button: 1, Small: 2, Big: 3}, waiting)
	if l.Big != 5 || l.Posts != nil {
		t.Errorf("the big blind was asked to post as well: %+v, posting %v", l.Positions, l.Posts)
	}
}

func TestANewPlayerOnTheSmallBlindsSeatPostsInstead(t *testing.T) {
	sitters := append(in(0, 1, 3), Sitter{Seat: 2, In: true, Owes: true, Posts: true})
	l := next(t, 6, Positions{Button: 0, Small: 1, Big: 2}, sitters)
	if want := (Positions{1, 2, 3}); l.Positions != want || !reflect.DeepEqual(l.Posts, []int{2}) {
		t.Errorf("got %+v, posting %v", l.Positions, l.Posts)
	}
}

func TestWhoTheBlindPassed(t *testing.T) {
	sitters := append(in(0, 1, 2, 5), Sitter{Seat: 3}, Sitter{Seat: 4})
	l := next(t, 6, Positions{Button: 0, Small: 1, Big: 2}, sitters)
	if l.Big != 5 || !reflect.DeepEqual(l.Missed, []int{3, 4}) {
		t.Errorf("got big blind %d, missed %v", l.Big, l.Missed)
	}
	l = next(t, 6, Positions{Button: 1, Small: 2, Big: 5}, sitters)
	if l.Missed != nil {
		t.Errorf("the blind went from 5 to 0, but passed %v", l.Missed)
	}
}

func TestNobodyPostsWhenOnlyTwoCanPlay(t *testing.T) {
	// Seat 2 has just lost its opponent, and somebody new sits down.
	for _, seat := range []int{0, 1, 3, 5} {
		for _, posts := range []bool{false, true} {
			sitters := append(in(2), Sitter{Seat: seat, In: true, Owes: true, Posts: posts})
			l := next(t, 6, Positions{Button: 4, Small: 4, Big: 2}, sitters)
			if len(l.Dealt) != 2 || l.Posts != nil || l.Big != seat || l.Button != 2 {
				t.Errorf("seat %d: got %+v, dealt %v, posting %v", seat, l.Positions, l.Dealt, l.Posts)
			}
			// The same when it is the other one's turn to be big blind.
			l = next(t, 6, Positions{Button: 2, Small: 2, Big: seat}, sitters)
			if len(l.Dealt) != 2 || l.Posts != nil || l.Big != 2 || l.Button != seat {
				t.Errorf("seat %d a hand later: got %+v, dealt %v, posting %v", seat, l.Positions, l.Dealt, l.Posts)
			}
		}
	}
	// Three people where only one doesn't owe, and it is that one's big blind.
	sitters := []Sitter{{Seat: 0, In: true}, {Seat: 2, In: true, Owes: true}, {Seat: 4, In: true, Owes: true}}
	l := next(t, 6, Positions{Button: 3, Small: 3, Big: 5}, sitters)
	if len(l.Dealt) != 3 || l.Posts != nil {
		t.Errorf("dealt %v, posting %v", l.Dealt, l.Posts)
	}
	if _, ok := NextLineup(6, Positions{}, append(in(2), Sitter{Seat: 3})); ok {
		t.Error("a hand was dealt to one player and somebody sitting out")
	}
}

// passedOver is the test's own slow way of telling: walk from one seat to the other.
func passedOver(seats, from, seat, to int) bool {
	for s := (from + 1) % seats; s != to; s = (s + 1) % seats {
		if s == seat {
			return true
		}
	}
	return false
}

func TestRandomEvenings(t *testing.T) {
	rng := rand.New(rand.NewPCG(11, 12))
	for range 10_000 {
		seats := 2 + rng.IntN(8)
		at := map[int]*Sitter{}
		var prev *Positions
		for range 30 {
			for s := range seats {
				switch p := at[s]; {
				case p == nil && rng.IntN(4) == 0:
					at[s] = &Sitter{Seat: s, In: true, Owes: prev != nil, Posts: rng.IntN(2) == 0}
				case p != nil && rng.IntN(12) == 0:
					delete(at, s)
				case p != nil && rng.IntN(8) == 0:
					p.In = !p.In
				}
			}
			var sitters []Sitter
			for s := range seats {
				if at[s] != nil {
					sitters = append(sitters, *at[s])
				}
			}
			var l Lineup
			var ok bool
			if prev == nil {
				l, ok = FirstLineup(seats, rng.IntN(seats), sitters)
			} else {
				l, ok = NextLineup(seats, *prev, sitters)
			}
			players := 0
			for _, s := range sitters {
				if s.In {
					players++
				}
			}
			if ok != (players >= 2) {
				t.Fatalf("%d can play, but a hand: %v", players, ok)
			}
			if !ok {
				continue
			}
			check := func(good bool, what string) {
				if !good {
					t.Fatalf("%s: %d seats, before %+v, now %+v, sitting %+v", what, seats, prev, l, sitters)
				}
			}
			check(len(l.Dealt) >= 2 && slices.IsSorted(l.Dealt), "the players")
			waived := false // too few could play, so nobody had to post
			for _, s := range l.Dealt {
				waived = waived || at[s].Owes && s != l.Big && !slices.Contains(l.Posts, s)
			}
			for _, s := range l.Dealt {
				check(at[s] != nil && at[s].In, "somebody who isn't playing was dealt in")
				check(len(l.Dealt) == 2 || !passedOver(seats, l.Small, s, l.Big), "a player between the blinds")
				check(len(l.Dealt) == 2 || waived || slices.Contains(l.Posts, s) || !passedOver(seats, l.Button, s, l.Small), "a player between the button and the small blind who didn't pay to join")
			}
			check(slices.Contains(l.Dealt, l.Big), "the big blind isn't playing")
			if len(l.Dealt) == 2 {
				check(l.Button == l.Small && slices.Contains(l.Dealt, l.Small) && l.Small != l.Big, "two players")
			} else {
				check(l.Button != l.Small && l.Small != l.Big && l.Big != l.Button && passedOver(seats, l.Button, l.Small, l.Big), "the order going round")
			}
			if prev != nil {
				check(l.Big != prev.Big, "the same big blind twice running")
				for _, s := range sitters {
					check(!s.In || !passedOver(seats, prev.Big, s.Seat, l.Big), "the big blind passed somebody who was in")
					check(slices.Contains(l.Missed, s.Seat) == (!s.In && passedOver(seats, prev.Big, s.Seat, l.Big)), "who the blind passed")
				}
			}
			for _, s := range l.Dealt {
				at[s].Owes = false
			}
			for _, s := range l.Missed {
				at[s].Owes = true
			}
			positions := l.Positions
			prev = &positions
		}
	}
}
