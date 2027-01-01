package poker

import (
	"errors"
	"reflect"
	"testing"
)

// The examples of the Poker TDA rules, 2026, with their own numbers. A is the first to
// act, B the next, and so on.
func TestTheLeastRaise(t *testing.T) {
	for _, c := range []struct {
		name  string
		hand  Hand
		moves string
		want  int
	}{
		{
			"rule 45, example 1", dealt(t, Stakes{Small: 100, Big: 200}, rich, rich, rich, rich),
			"2 call, 3 call, 0 call, 1 check, next, 0 bet 600, 1 raise 1600, 2 raise 3600", 5600,
		},
		{
			"rule 45, example 2", dealt(t, Stakes{Small: 50, Big: 100}, rich, rich, 150, rich),
			"2 all-in", 250,
		},
		{
			"rule 45, example 3", dealt(t, Stakes{Small: 100, Big: 200}, rich, rich, rich),
			"2 call, 0 call, 1 check, next, 0 check, 1 check, 2 check, next, 0 bet 300, 1 raise 1000", 1700,
		},
		{
			"rule 45, example 4-A", dealt(t, Stakes{Small: 25, Big: 50}, rich, rich, rich, rich),
			"2 raise 125", 200,
		},
		{
			"rule 49, example 2", dealt(t, Stakes{Small: 50, Big: 100}, rich, 600, 750, 900, rich, rich),
			"2 call, 3 call, 4 call, 5 call, 0 call, 1 check, next, 0 bet 300, 1 all-in, 2 all-in, 3 all-in, 4 call", 1100,
		},
		{
			"rule 49, example 3-A", dealt(t, Stakes{Small: 2000, Big: 4000}, rich, rich, rich, rich, 7500),
			"2 call, 3 fold, 4 all-in, 0 fold", 11_500,
		},
		{
			"an all-in smaller than the smallest bet", dealt(t, Stakes{Small: 50, Big: 100}, 130, rich, rich),
			"2 call, 0 call, 1 check, next, 0 all-in", 130,
		},
	} {
		if o := play(t, c.hand, c.moves).Options(); o.Min != c.want {
			t.Errorf("%s: the least raise is to %d, want %d", c.name, o.Min, c.want)
		}
	}
}

func TestWhoMayRaiseAgain(t *testing.T) {
	// Rule 49, example 1: two short all-ins add up to a full raise for A.
	h := dealt(t, Stakes{Small: 50, Big: 100}, rich, 225, rich, 300, rich)
	h = play(t, h, "2 call, 3 call, 4 call, 0 call, 1 check, next, 0 bet 100, 1 all-in, 2 call, 3 all-in, 4 call")
	may := func(name string, h Hand, seat int, want bool) {
		t.Helper()
		if o := h.Options(); h.Turn != seat || (o.Max > 0) != want {
			t.Errorf("%s: turn %d, %+v", name, h.Turn, o)
		}
	}
	may("example 1", h, 0, true)
	may("example 1-A", play(t, h, "0 call"), 2, false)
	may("example 1-B", play(t, h, "0 raise 300"), 2, true)

	h = dealt(t, Stakes{Small: 2000, Big: 4000}, rich, rich, rich, rich, 7500)
	h = play(t, h, "2 call, 3 fold, 4 all-in, 0 fold")
	may("example 3-A", play(t, h, "1 call"), 2, false)
	may("example 3-B", play(t, h, "1 raise 11500"), 2, true)

	// B raised in full, so A may raise again. B only faces C's short all-in, so B may not.
	h = dealt(t, Stakes{Small: 50, Big: 100}, rich, rich, 550)
	h = play(t, h, "2 call, 0 call, 1 check, next, 0 bet 100, 1 raise 300, 2 all-in")
	may("the first bettor", h, 0, true)
	may("the one who raised", play(t, h, "0 call"), 1, false)
}

func TestWorkedOutSizes(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	h := dealt(t, s, rich, rich, rich, rich)
	if o := h.Options(); o.Pot != 35 || o.Half != 25 || o.Triple != 30 {
		t.Errorf("first to act: %+v", o)
	}
	if o := play(t, h, "2 fold, 3 fold").Options(); o.Pot != 30 {
		t.Errorf("the small blind: %+v", o)
	}
	h = play(t, h, "2 raise 100, 3 call, 0 call, 1 fold, next")
	if o := h.Options(); o.Pot != 310 || o.Half != 155 || o.Triple != 0 {
		t.Errorf("310 in the middle and no bet: %+v", o)
	}
	// 100 into 300.
	h = dealt(t, s, rich, rich, rich)
	h = play(t, h, "2 raise 100, 0 call, 1 call, next, 0 bet 100")
	if o := h.Options(); o.Pot != 600 || o.Half != 350 || o.Triple != 300 {
		t.Errorf("100 into 300: %+v", o)
	}
	// Rounded to the small blind, not under the least raise, not over the stack.
	h = play(t, dealt(t, Stakes{Small: 25, Big: 50}, rich, 500, rich), "2 raise 130")
	if o := h.Options(); o.Half != 275 || o.Pot != 450 || o.Triple != 400 {
		t.Errorf("rounding: %+v", o)
	}
	if o := play(t, h, "0 raise 300").Options(); o.Max != 500 || o.Min != 470 || o.Pot != 500 || o.Triple != 500 {
		t.Errorf("a stack of 500: %+v", o)
	}
	// Both blinds are all in for 1 and 3, so half the pot would only make it 15.
	if o := dealt(t, s, 1, 3, rich, rich).Options(); o.Half != 20 || o.Min != 20 {
		t.Errorf("half of a tiny pot: %+v", o)
	}
}

func TestRefusals(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	facing := play(t, dealt(t, s, rich, rich, 960), "2 raise 45")
	quiet := play(t, dealt(t, s, 960, rich, rich), "2 call, 0 call, 1 check, next")
	short := play(t, dealt(t, Stakes{Small: 50, Big: 100}, rich, rich, 550), "2 call, 0 call, 1 check, next, 0 bet 100, 1 raise 300, 2 all-in, 0 call")
	alone := play(t, dealt(t, s, rich, 200), "1 all-in")
	poor := play(t, dealt(t, s, 60, rich, rich), "2 raise 45")
	for _, c := range []struct {
		name          string
		hand          Hand
		seat          int
		action        Action
		code, message string
	}{
		{"out of turn", facing, 1, Action{Kind: Fold}, "turn", "It isn’t your turn."},
		{"a check facing a bet", facing, 0, Action{Kind: Check}, "check", "There’s 40 to call."},
		{"a call of nothing", quiet, 0, Action{Kind: Call}, "call", "There’s nothing to call."},
		{"a small raise", facing, 0, Action{Kind: Raise, To: 79}, "min", "The minimum raise is to 80."},
		{"a raise of nothing", facing, 0, Action{Kind: Raise}, "min", "The minimum raise is to 80."},
		{"a small bet", quiet, 0, Action{Kind: Bet, To: 9}, "min", "The minimum bet is 10."},
		{"a bet below zero", quiet, 0, Action{Kind: Bet, To: -50}, "min", "The minimum bet is 10."},
		{"more than they have", quiet, 0, Action{Kind: Bet, To: 951}, "max", "You have 950 in all."},
		{"a raise with too few chips", poor, 0, Action{Kind: Raise, To: 59}, "min", "The minimum raise is to 80, so you can only go all in."},
		{"raising again after a short all-in", short, 1, Action{Kind: Raise, To: 900}, "closed", "You can only call or fold: the last all-in was too small to raise again."},
		{"all in after a short all-in", short, 1, Action{Kind: AllIn}, "closed", "You can only call or fold: the last all-in was too small to raise again."},
		{"raising against nobody", alone, 0, Action{Kind: Raise, To: 400}, "alone", "Everyone else is all in, so you can only call or fold."},
		{"something else", quiet, 0, Action{Kind: "dance"}, "move", "That isn’t a move."},
		{"a blind", quiet, 0, Action{Kind: BigBlind}, "move", "That isn’t a move."},
	} {
		before := c.hand.clone()
		got, err := c.hand.Act(c.seat, c.action)
		var no *Refusal
		if !errors.As(err, &no) || no.Code != c.code || no.Message != c.message {
			t.Errorf("%s: got %v", c.name, err)
		}
		if !reflect.DeepEqual(got, before) || !reflect.DeepEqual(c.hand, before) {
			t.Errorf("%s: the hand changed", c.name)
		}
	}
}

func TestAllIn(t *testing.T) {
	s := Stakes{Small: 5, Big: 10}
	last := func(h Hand) Move { return h.Moves[len(h.Moves)-1] }

	h := play(t, dealt(t, s, 30, rich, rich), "2 raise 40, 0 all-in")
	if m := last(h); m.Kind != Call || m.Amount != 25 || m.To != 30 || !m.AllIn || h.Bet != 40 {
		t.Errorf("a call: %+v, bet %d", m, h.Bet)
	}
	h = play(t, dealt(t, s, 200, rich, rich), "2 raise 40, 0 all-in")
	if m := last(h); m.Kind != Raise || m.To != 200 || !m.AllIn || h.Bet != 200 || h.Raise != 160 {
		t.Errorf("a full raise: %+v, bet %d, raise %d", m, h.Bet, h.Raise)
	}
	h = play(t, dealt(t, s, 60, rich, rich), "2 raise 40, 0 all-in")
	if m := last(h); m.Kind != Raise || m.To != 60 || h.Bet != 60 || h.Raise != 30 {
		t.Errorf("a short raise: %+v, bet %d, raise %d", m, h.Bet, h.Raise)
	}
	h = play(t, dealt(t, s, 100, rich, rich), "2 call, 0 call, 1 check, next, 0 all-in")
	if m := last(h); m.Kind != Bet || m.To != 90 || !m.AllIn || h.Raise != 90 {
		t.Errorf("a bet: %+v, raise %d", m, h.Raise)
	}
	// The same by naming the amount, and by calling.
	h = play(t, dealt(t, s, 60, rich, rich), "2 raise 40, 0 raise 60, 1 call, 2 call, next")
	if h.Turn != 1 {
		t.Errorf("somebody all in was asked to act: turn %d", h.Turn)
	}
	h = play(t, dealt(t, s, 30, rich, rich), "2 raise 40, 0 call")
	if m := last(h); m.Amount != 25 || !m.AllIn {
		t.Errorf("a call for less: %+v", m)
	}
	// "Bet" with a bet on the table means raise, and "raise" without one means bet.
	h = play(t, dealt(t, s, rich, rich, rich), "2 bet 40, 0 call, 1 call, next, 0 raise 50")
	if m := last(h); m.Kind != Bet || m.To != 50 {
		t.Errorf("a raise without a bet: %+v", m)
	}
}
