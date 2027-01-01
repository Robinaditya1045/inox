package poker

import (
	"encoding/json"
	"fmt"
	"reflect"
	"regexp"
	"slices"
	"strings"
	"testing"
	"time"
)

// Corners that turned up when the package was played against a second engine, written from
// the rules by somebody else.

func TestABetNobodyCalledGoesBackWhenItsPlayerLeaves(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 1000, 1000, 1000)
	h = play(t, h, "2 call, 0 call, 1 check, next, 0 check, 1 check, 2 check, next, 0 check, 1 check, 2 check, next, 0 bet 900, 1 fold").Leave(0)
	if want := []int{990, 990, 1020}; !reflect.DeepEqual(stacksOf(h), want) {
		t.Errorf("stacks %v, want %v", stacksOf(h), want)
	}
}

func TestAnAllInWinsNoMoreThanItCouldMatch(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, 100, 1000, 1000), "2 raise 900, 0 all-in").Leave(2)
	if h = play(t, h, "1 fold"); !reflect.DeepEqual(stacksOf(h), []int{210, 990, 900}) {
		t.Errorf("stacks %v, want [210 990 900]", stacksOf(h))
	}
}

// Rule 17, example 3.
func TestFaceUpAfterTheLastCheckWhenSomebodyIsAllIn(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 50, Big: 100}, 700, 9000, 9000), "2 call, 0 all-in, 1 call, 2 call, next, 1 check, 2 check, next, 1 bet 1000, 2 call, next, 1 check, 2 check")
	if !h.FaceUp {
		t.Error("the betting is over and somebody is all in, but the cards are still down")
	}
}

func TestAWalkPastAnEmptySmallBlindWinsSomething(t *testing.T) {
	entries := []Entry{{Seat: 0, Stack: 500}, {Seat: 1, Stack: 500}, {Seat: 3, Stack: 500}}
	h, err := Deal(Stakes{Small: 5, Big: 10}, Positions{Button: 1, Small: 2, Big: 3}, entries, stacked(t, ""))
	if err != nil {
		t.Fatal(err)
	}
	h = play(t, h, "0 fold, 1 fold")
	if h.Result.Pots[0].Wins[0].Amount == 0 {
		t.Error("the winner is told they won 0")
	}
	if b, _ := json.Marshal(h.Pots()); string(b) == "null" {
		t.Error("Pots() is null in JSON")
	}
}

func TestPotsAreTheSameAfterTheEnd(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, 100, 300, 500)
	h = play(t, h, "2 all-in, 0 all-in, 1 all-in, next, next, next")
	before, after := h.Pots(), h.Next().Pots()
	if len(before) != len(after) || before[0].Amount != after[0].Amount {
		t.Errorf("before %+v, after %+v", before, after)
	}
}

func TestTheLeastBetIsCalledABet(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, 14, rich, rich), "2 call, 0 call, 1 check, next")
	if _, err := h.Act(0, Action{Kind: Bet, To: 3}); err.Error() != "The minimum bet is 10, so you can only go all in." {
		t.Error(err)
	}
}

func TestALineupWithNobodyInsideTheTableComesBack(t *testing.T) {
	done := make(chan bool, 1)
	go func() { _, ok := NextLineup(6, Positions{Button: 6, Small: 7, Big: 8}, in(6, 7, 8)); done <- ok }()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Error("NextLineup never returns")
	}
}

func TestACopyWithATurnNobodyHasIsNotLoaded(t *testing.T) {
	b, err := dealt(t, Stakes{Small: 5, Big: 10}, rich, rich).Save()
	if err != nil {
		t.Fatal(err)
	}
	wrong := strings.Replace(string(b), `"turn":1`, `"turn":7`, 1)
	if _, err := Load([]byte(wrong)); err == nil || wrong == string(b) {
		t.Errorf("loaded with seat 7 to act: %v", err)
	}
}

// A hand printed into a log or an error by mistake must not give anybody's cards away.
func TestPrintingAHandShowsNoCards(t *testing.T) {
	a := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd"}, dull, rich, rich)
	b := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"Qs Qd", "Js Jd"}, dull, rich, rich)
	address := regexp.MustCompile(`0x[0-9a-f]+`)
	for _, format := range []string{"%v", "%+v", "%#v"} {
		if x, y := address.ReplaceAllString(fmt.Sprintf(format, a), ""), address.ReplaceAllString(fmt.Sprintf(format, b), ""); x != y {
			t.Errorf("%s tells two hands apart:\n%s\n%s", format, x, y)
		}
	}
}

// Everything a player did is written down, folds, checks and leaving included: the seats'
// "last action" and the hand history are made from it.
func TestEveryMoveIsWrittenDown(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, rich, 100, rich, rich), "2 raise 30, 3 fold, 0 call, 1 call, next, 0 check, 1 all-in, 2 call").Leave(0)
	var got []string
	for _, m := range h.Moves {
		got = append(got, fmt.Sprintf("%d %s %s %d %d %v", m.Seat, m.Street, m.Kind, m.Amount, m.To, m.AllIn))
	}
	want := "0 preflop small 5 5 false; 1 preflop big 10 10 false; 2 preflop raise 30 30 false; 3 preflop fold 0 0 false; " +
		"0 preflop call 25 30 false; 1 preflop call 20 30 false; 0 flop check 0 0 false; 1 flop bet 70 70 true; 2 flop call 70 70 false; 0 flop fold 0 0 false"
	if strings.Join(got, "; ") != want {
		t.Errorf("got  %s\nwant %s", strings.Join(got, "; "), want)
	}
}

func TestNextDoesNothingUntilARoundIsDone(t *testing.T) {
	h := dealt(t, Stakes{Small: 5, Big: 10}, rich, rich)
	if !reflect.DeepEqual(h.Next(), h) {
		t.Error("it dealt the flop while somebody was to act")
	}
	if h.Leave(0).Options() != (Options{}) {
		t.Error("options after the end")
	}
	h = play(t, h, "1 call, 0 check")
	before := reload(t, h)
	flop := h.Next()
	if !reflect.DeepEqual(h, before) || len(flop.Board) != 3 {
		t.Error("dealing the flop changed the hand before it")
	}
	over := play(t, h, "next, 0 check, 1 check, next, 0 check, 1 check, next, 0 check, 1 check, next")
	if !reflect.DeepEqual(over.Next(), over) {
		t.Error("the pots were paid twice")
	}
}

func TestTwoMovesFromOneHandDontMix(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, rich, rich, rich, rich), "2 call, 3 call, 0 call")
	a := play(t, h, "1 raise 40")
	was := reload(t, a)
	play(t, h, "1 check")
	if !reflect.DeepEqual(a, was) {
		t.Errorf("another move from the same hand changed this one: %+v", a.Moves)
	}
}

func TestOnlyWhoOwesAndChoseToPays(t *testing.T) {
	sitters := []Sitter{
		{Seat: 0, In: true, Posts: true}, // posted some hands ago, and the flag is still up
		{Seat: 1, In: true}, {Seat: 2, In: true}, {Seat: 3, In: true},
		{Seat: 4, Owes: true, Posts: true},           // sitting out
		{Seat: 5, In: true, Owes: true},              // waiting for the blind
		{Seat: 6, In: true, Owes: true, Posts: true}, // paying
	}
	l := next(t, 7, Positions{Button: 0, Small: 1, Big: 2}, sitters)
	if !slices.Equal(l.Posts, []int{6}) || !slices.Equal(l.Dealt, []int{0, 1, 2, 3, 6}) {
		t.Errorf("dealt %v, posting %v", l.Dealt, l.Posts)
	}
	slices.Reverse(sitters)
	sitters = append(sitters, Sitter{Seat: 8}, Sitter{Seat: 7})
	if l = next(t, 9, Positions{Button: 0, Small: 3, Big: 6}, sitters); !slices.IsSorted(l.Dealt) || !slices.Equal(l.Missed, []int{7, 8}) {
		t.Errorf("from sitters in another order: dealt %v, missed %v", l.Dealt, l.Missed)
	}
	// Two play while a third waits: the third isn't let in for nothing.
	l = next(t, 6, Positions{Button: 2, Small: 2, Big: 0}, append(in(0, 2), Sitter{Seat: 4, In: true, Owes: true}))
	if !slices.Equal(l.Dealt, []int{0, 2}) || l.Posts != nil {
		t.Errorf("dealt %v, posting %v", l.Dealt, l.Posts)
	}
}

func TestTheButtonBetsTheRiverHeadsUp(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd"}, dull, rich, rich)
	h = play(t, h, "1 call, 0 check, next, 0 check, 1 check, next, 0 check, 1 check, next, 0 check, 1 bet 50, 0 call, next")
	if !slices.Equal(h.Result.Shown, []int{1, 0}) {
		t.Errorf("shown %v", h.Result.Shown)
	}
}

func TestExactlyEnoughToCall(t *testing.T) {
	h := play(t, dealt(t, Stakes{Small: 5, Big: 10}, 50, rich, rich), "2 raise 50")
	if o := h.Options(); o.Call != 45 || o.Min != 0 || o.Max != 0 {
		t.Errorf("%+v", o)
	}
	if _, err := h.Act(0, Action{Kind: Raise, To: 50}); err == nil || err.Error() != "You have 50 in all." {
		t.Errorf("%v", err)
	}
}

func TestSeatZeroAndSomebodyWhoHasFolded(t *testing.T) {
	h := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd", "Qs Qd"}, dull, rich, rich, rich)
	if h.Name(0) != "Pair of aces" {
		t.Errorf("seat 0 has %q", h.Name(0))
	}
	folded := play(t, h, "2 fold")
	if !reflect.DeepEqual(folded.Leave(2), folded) {
		t.Error("leaving after folding changed the hand")
	}
	if won, err := play(t, h, "2 fold").Leave(1).Show(0); err != nil || !slices.Equal(won.Result.Shown, []int{0}) {
		t.Errorf("seat 0 couldn't show: %v", err)
	}
}

func TestACopyWithCardsMissingIsNotLoaded(t *testing.T) {
	b, err := dealtCards(t, Stakes{Small: 5, Big: 10}, []string{"As Ad", "Ks Kd"}, dull, rich, rich).Save()
	if err != nil {
		t.Fatal(err)
	}
	for _, cut := range []string{`,["Ks","Kd"]`, `"2c",`} {
		if _, err := Load([]byte(strings.Replace(string(b), cut, "", 1))); err == nil {
			t.Errorf("loaded without %s", cut)
		}
	}
}

// The button and the small blind are on seats 0 and 1, which are empty.
func TestAHandWithADeadButtonAndNoSmallBlind(t *testing.T) {
	entries := []Entry{{Seat: 2, Stack: 500}, {Seat: 4, Stack: 500}, {Seat: 5, Stack: 500}}
	h, err := Deal(Stakes{Small: 5, Big: 10}, Positions{Button: 0, Small: 1, Big: 2}, entries, stacked(t, ""))
	if err != nil {
		t.Fatal(err)
	}
	h = play(t, h, "4 call, 5 call, 2 check, next, 2 check, 4 check, 5 check, next, 2 check, 4 check, 5 check, next, 2 check, 4 check, 5 check, next")
	if h.Result.Shown[0] != 2 {
		t.Errorf("shown %v, want the first left of the button to start", h.Result.Shown)
	}
}

func TestEqualAllInsReturnNothingAndAPotForOneHasNoName(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	if h := play(t, dealt(t, s, 100, 100), "1 all-in, 0 all-in"); h.Returned != nil {
		t.Errorf("returned %+v", *h.Returned)
	}
	h := play(t, dealt(t, s, rich, 3, rich), "2 call, 0 fold, next, next, next, next")
	if p := h.Result.Pots; len(p) != 2 || p[0].Name == "" || p[1].Name != "" {
		t.Errorf("pots %+v", p)
	}
}
