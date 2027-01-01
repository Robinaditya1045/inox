package poker

import (
	"encoding/json"
	"reflect"
	"strings"
	"testing"
)

func reload(t *testing.T, h Hand) Hand {
	t.Helper()
	b, err := h.Save()
	if err != nil {
		t.Fatal(err)
	}
	back, err := Load(b)
	if err != nil {
		t.Fatal(err)
	}
	return back
}

func TestAHandSurvivesARestartAtAnyMoment(t *testing.T) {
	moves := strings.Split("2 raise 30, 0 fold, 1 call, next, 1 check, 2 bet 40, 1 raise 100, 2 call, next, 1 all-in, 2 call, next, next", ", ")
	start := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 1000, 800, 1200)
	end := play(t, start, strings.Join(moves, ", "))
	for n := range len(moves) + 1 {
		h := start
		if n > 0 {
			h = play(t, start, strings.Join(moves[:n], ", "))
		}
		back := reload(t, h)
		if !reflect.DeepEqual(back, h) {
			t.Fatalf("after %d moves: loaded %+v, want %+v", n, back, h)
		}
		if n < len(moves) {
			back = play(t, back, strings.Join(moves[n:], ", "))
		}
		if !reflect.DeepEqual(back, end) {
			t.Errorf("restarted after %d moves it ended differently", n)
		}
	}
	if _, err := Load([]byte(`{"players":`)); err == nil {
		t.Error("half a hand was loaded")
	}
	if _, err := Load([]byte(`{"players":[{"seat":1}],"holes":[]}`)); err == nil {
		t.Error("a hand without its cards was loaded")
	}
}

func TestWhoSeesWhichCards(t *testing.T) {
	deal := func(stacks ...int) Hand {
		return dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, stacks...)
	}
	sees := func(h Hand, viewer int, want ...int) {
		t.Helper()
		seen := h.Seen(viewer)
		if len(seen) != len(want) {
			t.Errorf("viewer %d sees %v, want seats %v", viewer, seen, want)
		}
		for _, seat := range want {
			if seen[seat] != h.Hole(seat) {
				t.Errorf("viewer %d sees %v at seat %d", viewer, seen[seat], seat)
			}
		}
	}
	h := deal(rich, rich, rich)
	if got := h.Hole(1); got != [2]Card(cards(t, "Ks Kd")) {
		t.Errorf("seat 1 has %v", got)
	}
	sees(h, 0, 0)
	sees(h, 2, 2)
	sees(h, Nobody)
	sees(h, 8)

	h = play(t, h, "2 call, 0 call, 1 check, next, 0 bet 20, 1 fold, 2 call, next, 0 check, 2 check, next, 0 check, 2 check, next")
	sees(h, Nobody, 0)      // the winner was also first to show
	sees(h, 1, 0, 1)        // folded, and still sees their own
	sees(h, 0, 0)           // the loser didn't have to show
	shown, _ := h.Show(2)   // but may
	sees(shown, 1, 0, 1, 2) // and then everyone sees it

	h = play(t, deal(300, rich, rich), "2 fold, 0 all-in, 1 call")
	sees(h, Nobody, 0, 1)
	sees(h, 2, 0, 1, 2)
}

func TestWhatAHandIsCalledSoFar(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Qd", "9s 4d"}, dull, rich, rich, rich)
	if got := h.Name(1); got != "King high" {
		t.Errorf("before the flop: %q", got)
	}
	h = play(t, h, "2 call, 0 call, 1 check, next")
	if got := h.Name(2); got != "Pair of nines" {
		t.Errorf("after the flop: %q", got)
	}
	if got := h.Name(7); got != "" {
		t.Errorf("an empty seat has %q", got)
	}
}

// What is exported goes to every browser as it is, so it must not hold a hidden card.
func leaks(t *testing.T, h Hand) string {
	t.Helper()
	b, err := json.Marshal(h)
	if err != nil {
		t.Fatal(err)
	}
	hidden := h.coming
	for _, hole := range h.holes {
		hidden = append(hidden[:len(hidden):len(hidden)], hole[:]...)
	}
	for _, c := range hidden {
		if strings.Contains(string(b), `"`+c.String()+`"`) {
			return c.String() + " in " + string(b)
		}
	}
	return ""
}

func TestThePublicHandHoldsNoHiddenCard(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, 200, 300)
	for _, m := range strings.Split("2 all-in, 0 all-in, 1 all-in, next, next, next, next", ", ") {
		if found := leaks(t, h); found != "" {
			t.Fatal(found)
		}
		h = play(t, h, m)
	}
	if found := leaks(t, h); found != "" {
		t.Fatal(found)
	}
}
