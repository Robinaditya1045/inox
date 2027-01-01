package poker

import (
	"math"
	"slices"
)

// Win is chips going to a player.
type Win struct {
	Seat   int `json:"seat"`
	Amount int `json:"amount"`
}

// Pot is chips that some of the players can win.
type Pot struct {
	Amount int    `json:"amount"`
	Seats  []int  `json:"seats"`
	Wins   []Win  `json:"wins"`
	Name   string `json:"name"` // the winning hand, or empty if nobody had to show one
}

// Result is how a hand ended.
type Result struct {
	Pots  []Pot `json:"pots"`  // the main pot first
	Shown []int `json:"shown"` // whose cards are face up, in the order they show
}

// Pots is the chips in the middle, the main pot first. There is one more for every amount
// somebody is all in for. Chips of players who folded stay in, and a bet that is still
// being matched belongs to the last pot.
func (h Hand) Pots() []Pot {
	if h.Result != nil {
		return h.Result.Pots
	}
	var allIns []int
	for _, p := range h.Players {
		if !p.Folded && p.Stack == 0 {
			allIns = append(allIns, p.In)
		}
	}
	slices.Sort(allIns)

	var pots []Pot
	below := 0
	add := func(upTo int) {
		pot := Pot{Seats: []int{}, Wins: []Win{}}
		for _, p := range h.Players {
			pot.Amount += min(p.In, upTo) - min(p.In, below)
			if !p.Folded && (p.Stack > 0 || p.In > below) {
				pot.Seats = append(pot.Seats, p.Seat)
			}
		}
		switch {
		case pot.Amount == 0:
		case len(pot.Seats) == 0:
			// Left by somebody who folded after betting more than anyone still in.
			pots[len(pots)-1].Amount += pot.Amount
		default:
			pots = append(pots, pot)
		}
		below = upTo
	}
	for _, in := range slices.Compact(allIns) {
		add(in)
	}
	add(math.MaxInt)
	return pots
}

// giveBack returns the part of a bet that nobody matched. That also goes for somebody who
// bet and left (rules 16 and 67): what was called is lost, the rest was never at stake.
// Blinds and antes were (rule 32).
func (h *Hand) giveBack() {
	for i, p := range h.Players {
		matched := 0
		for j, q := range h.Players {
			if j != i {
				matched = max(matched, q.In)
			}
		}
		if p.Folded {
			matched = max(matched, h.forced(p.Seat))
		}
		if extra := p.In - matched; extra > 0 && matched > 0 {
			h.Players[i].Stack += extra
			h.Players[i].In = matched
			h.Players[i].Bet = max(0, p.Bet-extra)
			h.Returned = &Win{Seat: p.Seat, Amount: extra}
			return
		}
	}
}

// forced is what a player paid before they had any choice.
func (h *Hand) forced(seat int) int {
	paid := 0
	for _, m := range h.Moves {
		if m.Seat == seat && slices.Contains([]Kind{Ante, SmallBlind, BigBlind, Post}, m.Kind) {
			paid += m.Amount
		}
	}
	return paid
}

// uncontested gives everything to the only player left, who doesn't have to show.
func (h *Hand) uncontested() {
	i := slices.IndexFunc(h.Players, func(p Player) bool { return !p.Folded })
	pot := Pot{Seats: []int{h.Players[i].Seat}}
	for _, p := range h.Players {
		pot.Amount += p.In
	}
	pot.Wins = []Win{{Seat: h.Players[i].Seat, Amount: pot.Amount}}
	h.Players[i].Stack += pot.Amount
	h.end(&Result{Pots: []Pot{pot}, Shown: []int{}})
}

// showdown gives every pot to the best hand that can win it.
func (h *Hand) showdown() {
	strengths := map[int]Strength{}
	anyAllIn := false
	for i, p := range h.Players {
		if !p.Folded {
			strengths[p.Seat] = h.strength(i)
			anyAllIn = anyAllIn || p.Stack == 0
		}
	}

	r := &Result{Pots: h.Pots(), Shown: []int{}}
	won := map[int]bool{}
	for k := range r.Pots {
		pot := &r.Pots[k]
		var best Strength
		for _, seat := range pot.Seats {
			best = max(best, strengths[seat])
		}
		var winners []int // as indexes, left of the button first: that is who gets the odd chips
		for _, i := range h.leftOf(h.Button) {
			if seat := h.Players[i].Seat; slices.Contains(pot.Seats, seat) && strengths[seat] == best {
				winners = append(winners, i)
			}
		}
		if len(pot.Seats) > 1 {
			pot.Name = best.String()
		}
		for n, i := range winners {
			share := pot.Amount / len(winners)
			if n < pot.Amount%len(winners) {
				share++
			}
			seat := h.Players[i].Seat
			h.Players[i].Stack += share
			pot.Wins = append(pot.Wins, Win{Seat: seat, Amount: share})
			won[seat] = true
		}
	}

	for n, i := range h.showOrder() {
		if seat := h.Players[i].Seat; n == 0 || won[seat] || anyAllIn {
			r.Shown = append(r.Shown, seat)
		}
	}
	h.end(r)
}

// showOrder is everyone still in, starting with the last to bet or raise on the river, or
// with the first left of the button if nobody did (rule 18).
func (h *Hand) showOrder() []int {
	order := slices.DeleteFunc(h.leftOf(h.Button), func(i int) bool { return h.Players[i].Folded })
	for _, m := range slices.Backward(h.Moves) {
		if m.Street != River {
			break
		}
		if m.Kind == Bet || m.Kind == Raise {
			if n := slices.Index(order, h.index(m.Seat)); n > 0 {
				return append(order[n:], order[:n]...)
			}
			break
		}
	}
	return order
}

func (h *Hand) strength(i int) Strength {
	return Evaluate(append(h.holes[i][:], h.Board...)...)
}

func (h *Hand) end(r *Result) {
	h.Stage, h.Turn, h.Result = Over, Nobody, r
	for i := range h.Players {
		h.Players[i].Bet = 0
	}
}

// Leave is somebody getting up, or being made to, whoever's turn it is. They fold, unless
// they have nothing left to decide: then their hand plays on, and can still win.
func (h Hand) Leave(seat int) Hand {
	i := h.index(seat)
	decided := h.FaceUp || h.Street == River && h.Stage == Dealing
	if i < 0 || h.Stage == Over || decided || h.Players[i].Folded || h.Players[i].Stack == 0 {
		return h
	}
	h = h.clone()
	h.Players[i].Folded = true
	h.note(i, Fold, 0)
	from := h.Turn
	if from == Nobody {
		from = seat
	} else if from != seat && h.stillIn() > 1 && h.decides(h.index(from)) {
		return h // it stays their turn
	}
	h.moveOn(from)
	return h
}

func (h *Hand) stillIn() int {
	n := 0
	for _, p := range h.Players {
		if !p.Folded {
			n++
		}
	}
	return n
}

// Show turns up a hand that didn't have to be shown. Folded cards stay hidden for good.
func (h Hand) Show(seat int) (Hand, error) {
	i := h.index(seat)
	if h.Stage != Over || i < 0 || h.Players[i].Folded || slices.Contains(h.Result.Shown, seat) {
		return h, refuse("show", "There’s nothing to show.")
	}
	r := *h.Result
	r.Shown = append(slices.Clone(r.Shown), seat)
	h.Result = &r
	return h, nil
}
