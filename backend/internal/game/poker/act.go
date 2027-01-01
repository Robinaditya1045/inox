package poker

import "fmt"

// Options is what the player whose turn it is may do. They can always fold.
type Options struct {
	Check bool `json:"check"`
	Call  int  `json:"call"` // chips it costs, 0 when there is nothing to call
	// The smallest and largest bet they may make in all, or 0 when they can't raise.
	Min int `json:"min"`
	Max int `json:"max"`
	// Worked-out bets: half the pot, the pot, and three times the current bet.
	Half   int `json:"half"`
	Pot    int `json:"pot"`
	Triple int `json:"triple"`
}

// Action is what a player asks for. Bet and Raise mean the same: make my bet To in all.
type Action struct {
	Kind Kind `json:"kind"`
	To   int  `json:"to"`
}

// Refusal is why a move isn't allowed, in words for the player.
type Refusal struct {
	Code    string `json:"code"`
	Message string `json:"message"`
}

func (r *Refusal) Error() string { return r.Message }

func refuse(code, message string, a ...any) error {
	return &Refusal{Code: code, Message: fmt.Sprintf(message, a...)}
}

// mayRaise is nil if a player may make the bet bigger. Somebody who has acted may only
// do it again when they now face at least a full raise, all at once or in parts (rule 49).
func (h *Hand) mayRaise(i int) error {
	p := h.Players[i]
	switch {
	case h.alone(i):
		return refuse("alone", "Everyone else is all in, so you can only call or fold.")
	case p.Acted && h.Bet-p.ActedOn < h.Raise:
		return refuse("closed", "You can only call or fold: the last all-in was too small to raise again.")
	case p.Stack <= h.owes(i):
		return refuse("max", "You have %d in all.", p.Bet+p.Stack)
	}
	return nil
}

// Options is what the player whose turn it is may do.
func (h Hand) Options() Options {
	if h.Stage != Betting {
		return Options{}
	}
	i := h.index(h.Turn)
	p, owes := h.Players[i], h.owes(i)
	o := Options{Check: owes == 0, Call: min(owes, p.Stack)}
	if h.mayRaise(i) != nil {
		return o
	}
	o.Max = p.Bet + p.Stack
	o.Min = min(h.Bet+h.Raise, o.Max)

	pot := owes // a raise calls first
	for _, p := range h.Players {
		pot += p.In
	}
	// Rounded to the small blind. It takes twice the bet, so that half a pot has no half chip.
	size := func(twice int) int {
		small := h.Stakes.Small
		return min(max((twice+small)/(2*small)*small, o.Min), o.Max)
	}
	o.Half, o.Pot = size(2*h.Bet+pot), size(2*(h.Bet+pot))
	if h.Bet > 0 {
		o.Triple = size(2 * 3 * h.Bet)
	}
	return o
}

// Act makes a move. If it isn't allowed the error is a *Refusal and the hand is unchanged.
func (h Hand) Act(seat int, a Action) (Hand, error) {
	if h.Stage != Betting || seat != h.Turn {
		return h, refuse("turn", "It isn’t your turn.")
	}
	i := h.index(seat)
	o := h.Options()
	next := h.clone()
	switch a.Kind {
	case Fold:
		next.Players[i].Folded = true
		next.note(i, Fold, 0)
	case Check:
		if !o.Check {
			return h, refuse("check", "There’s %d to call.", o.Call)
		}
		next.note(i, Check, 0)
	case Call:
		if o.Check {
			return h, refuse("call", "There’s nothing to call.")
		}
		next.pay(i, Call, o.Call)
	case AllIn:
		if p := h.Players[i]; p.Stack == o.Call {
			next.pay(i, Call, o.Call)
			break
		}
		if err := h.mayRaise(i); err != nil {
			return h, err
		}
		next.raiseTo(i, o.Max)
	case Bet, Raise:
		if err := h.checkRaise(i, a.To, o); err != nil {
			return h, err
		}
		next.raiseTo(i, a.To)
	default:
		return h, refuse("move", "That isn’t a move.")
	}
	next.Players[i].Acted = true
	next.Players[i].ActedOn = next.Bet
	next.moveOn(seat)
	return next, nil
}

func (h *Hand) checkRaise(i, to int, o Options) error {
	if err := h.mayRaise(i); err != nil {
		return err
	}
	least := h.Bet + h.Raise
	switch {
	case to > o.Max:
		return refuse("max", "You have %d in all.", o.Max)
	case to >= o.Min:
		return nil
	case least > o.Max:
		return refuse("min", "The minimum raise is to %d, so you can only go all in.", least)
	case h.Bet == 0:
		return refuse("min", "The minimum bet is %d.", least)
	}
	return refuse("min", "The minimum raise is to %d.", least)
}

// raiseTo makes somebody's bet this much in all. An all-in that adds less than a full
// raise leaves what the next raise must add as it was (rule 45).
func (h *Hand) raiseTo(i, to int) {
	kind := Raise
	if h.Bet == 0 {
		kind = Bet
	}
	h.pay(i, kind, to-h.Players[i].Bet)
	h.Raise = max(h.Raise, to-h.Bet)
	h.Bet = to
}
