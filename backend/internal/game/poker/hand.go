package poker

import (
	"cmp"
	"errors"
	"fmt"
	"slices"
)

// MaxPlayers is how many can be dealt into one hand.
const MaxPlayers = 9

// Stakes are what every hand at a table costs.
type Stakes struct {
	Small int `json:"small"`
	Big   int `json:"big"`
	Ante  int `json:"ante"`
}

// Entry is somebody about to be dealt in.
type Entry struct {
	Seat  int
	Stack int
	Posts bool // pays a big blind to join, see Lineup
}

// Street is how far a hand has come.
type Street string

const (
	Preflop Street = "preflop"
	Flop    Street = "flop"
	Turn    Street = "turn"
	River   Street = "river"
)

// Stage is what a hand is waiting for.
type Stage string

const (
	Betting Stage = "betting" // the player whose turn it is
	Dealing Stage = "dealing" // Next
	Over    Stage = "over"    // nothing: see the Result
)

// Player is somebody in the hand. Chips are in Stack, or in the middle.
type Player struct {
	Seat    int  `json:"seat"`
	Start   int  `json:"start"` // what they sat down to this hand with
	Stack   int  `json:"stack"`
	Bet     int  `json:"bet"` // in front of them this round
	In      int  `json:"in"`  // everything they have put in this hand
	Folded  bool `json:"folded"`
	Acted   bool `json:"acted"`    // this round
	ActedOn int  `json:"acted_on"` // the bet they had to match when they last did
}

// Kind is a sort of move.
type Kind string

const (
	Ante       Kind = "ante"
	SmallBlind Kind = "small"
	BigBlind   Kind = "big"
	Post       Kind = "post"
	Fold       Kind = "fold"
	Check      Kind = "check"
	Call       Kind = "call"
	Bet        Kind = "bet"
	Raise      Kind = "raise"
	// AllIn can only be asked for. It is written down as the call, bet or raise it was.
	AllIn Kind = "all-in"
)

// Move is something a player did.
type Move struct {
	Seat   int    `json:"seat"`
	Street Street `json:"street"`
	Kind   Kind   `json:"kind"`
	Amount int    `json:"amount"` // chips it cost
	To     int    `json:"to"`     // their bet this round after it
	AllIn  bool   `json:"all_in"`
}

// Hand is one hand at one moment. It is a value: a move returns a new hand and leaves
// this one as it was.
//
// Everything exported may be known by everyone. The cards may not, so they are not in
// its JSON, and other packages only get them from Seen, Name, Hole and Save.
type Hand struct {
	Stakes Stakes `json:"stakes"`
	Positions
	Players  []Player `json:"players"` // lowest seat first
	Street   Street   `json:"street"`
	Stage    Stage    `json:"stage"`
	Board    []Card   `json:"board"`
	Bet      int      `json:"bet"`      // what everyone has to match this round
	Raise    int      `json:"raise"`    // the last full bet or raise: the next one adds at least this
	Turn     int      `json:"turn"`     // the seat to act, or Nobody
	FaceUp   bool     `json:"face_up"`  // the betting is over with somebody all in, so every hand still in is shown
	Returned *Win     `json:"returned"` // the part of a bet nobody matched
	Moves    []Move   `json:"moves"`
	Result   *Result  `json:"result"`

	*hidden
}

// hidden is every card that isn't public. It is behind a pointer so that a hand printed
// into a log or an error shows an address and not the cards. It is never changed, only
// replaced.
type hidden struct {
	holes  [][2]Card // as Players
	coming []Card    // the rest of the board
}

// Nobody is the Turn when no seat has to act.
const Nobody = -1

// Deal starts a hand. Cards go out two at a time from the left of the button, and the
// board follows them, straight from the top of the deck.
func Deal(s Stakes, at Positions, entries []Entry, deck Deck) (Hand, error) {
	switch {
	case s.Small < 1 || s.Big < s.Small || s.Ante < 0:
		return Hand{}, fmt.Errorf("stakes make no sense: %+v", s)
	case len(entries) < 2 || len(entries) > MaxPlayers:
		return Hand{}, fmt.Errorf("can't deal to %d players", len(entries))
	case !slices.ContainsFunc(entries, func(e Entry) bool { return e.Seat == at.Big }):
		return Hand{}, errors.New("the big blind isn't in the hand")
	}

	entries = slices.SortedFunc(slices.Values(entries), func(a, b Entry) int { return cmp.Compare(a.Seat, b.Seat) })
	h := Hand{
		Stakes: s, Positions: at, Street: Preflop, Board: []Card{}, Bet: s.Big, Raise: s.Big, Turn: Nobody,
		hidden: &hidden{holes: make([][2]Card, len(entries))},
	}
	for i, e := range entries {
		if e.Stack < 1 || i > 0 && e.Seat == entries[i-1].Seat {
			return Hand{}, fmt.Errorf("seat %d is there twice or has no chips", e.Seat)
		}
		h.Players = append(h.Players, Player{Seat: e.Seat, Start: e.Stack, Stack: e.Stack})
	}

	order := h.leftOf(at.Button)
	for n, i := range order {
		h.holes[i] = [2]Card(deck[2*n:])
		h.pay(i, Ante, s.Ante)
	}
	h.coming = slices.Clone(deck[2*len(order):][:5])
	for _, i := range order {
		switch e := entries[i]; {
		case e.Seat == at.Big:
			h.pay(i, BigBlind, s.Big)
		case e.Posts:
			h.pay(i, Post, s.Big)
		case e.Seat == at.Small:
			h.pay(i, SmallBlind, s.Small)
		}
	}
	h.moveOn(at.Big)
	return h, nil
}

// Next deals the next street, or settles the hand after the river. Until it is called a
// finished round stays as it was, so that everyone can see the last move.
func (h Hand) Next() Hand {
	if h.Stage != Dealing {
		return h
	}
	h = h.clone()
	n := 1
	switch h.Street {
	case Preflop:
		h.Street, n = Flop, 3
	case Flop:
		h.Street = Turn
	case Turn:
		h.Street = River
	case River:
		h.showdown()
		return h
	}
	h.Board = append(h.Board, h.coming[:n]...)
	h.hidden = &hidden{h.holes, h.coming[n:]}
	h.Bet, h.Raise = 0, h.Stakes.Big
	for i := range h.Players {
		p := &h.Players[i]
		p.Bet, p.Acted, p.ActedOn = 0, false, 0
	}
	h.moveOn(h.Button)
	return h
}

// clone copies everything a move may change.
func (h Hand) clone() Hand {
	h.Players = slices.Clone(h.Players)
	h.Board = slices.Clone(h.Board)
	h.Moves = slices.Clone(h.Moves)
	return h
}

// leftOf is everyone in the hand, as indexes into Players, going round from the left of
// a seat. That seat comes last if it is in the hand.
func (h *Hand) leftOf(seat int) []int {
	first := 0
	for first < len(h.Players) && h.Players[first].Seat <= seat {
		first++
	}
	order := make([]int, len(h.Players))
	for n := range order {
		order[n] = (first + n) % len(order)
	}
	return order
}

// index is where a seat is in Players, or -1.
func (h *Hand) index(seat int) int {
	return slices.IndexFunc(h.Players, func(p Player) bool { return p.Seat == seat })
}

// pay moves chips from a player to the middle, as many as they have, and writes it down.
func (h *Hand) pay(i int, kind Kind, amount int) {
	p := &h.Players[i]
	amount = min(amount, p.Stack)
	if amount == 0 {
		return
	}
	p.Stack -= amount
	p.In += amount
	if kind != Ante {
		p.Bet += amount
	}
	h.note(i, kind, amount)
}

func (h *Hand) note(i int, kind Kind, amount int) {
	p := h.Players[i]
	h.Moves = append(h.Moves, Move{
		Seat: p.Seat, Street: h.Street, Kind: kind, Amount: amount, To: p.Bet, AllIn: amount > 0 && p.Stack == 0,
	})
}

// alone says whether nobody else still in has a chip left to bet with.
func (h *Hand) alone(i int) bool {
	for j, p := range h.Players {
		if j != i && !p.Folded && p.Stack > 0 {
			return false
		}
	}
	return true
}

// owes is what a player has to add to stay in. When nobody else can bet any more they
// only have to match what the others have really put in, which a short blind may not be.
func (h *Hand) owes(i int) int {
	match := h.Bet
	if h.alone(i) {
		match = 0
		for j, p := range h.Players {
			if j != i && !p.Folded {
				match = max(match, p.Bet)
			}
		}
	}
	return max(0, match-h.Players[i].Bet)
}

// decides says whether a player still has something to decide this round.
func (h *Hand) decides(i int) bool {
	p := h.Players[i]
	return !p.Folded && p.Stack > 0 && (h.owes(i) > 0 || !p.Acted && !h.alone(i))
}

// moveOn gives the turn to the next player who has something to decide, starting left of
// a seat. If nobody has, the round is done, and maybe the hand.
func (h *Hand) moveOn(seat int) {
	h.Turn = Nobody
	in, withChips := 0, 0
	for _, p := range h.Players {
		if !p.Folded {
			in++
			if p.Stack > 0 {
				withChips++
			}
		}
	}
	if in == 1 {
		h.giveBack()
		h.uncontested()
		return
	}
	for _, i := range h.leftOf(seat) {
		if h.decides(i) {
			h.Stage, h.Turn = Betting, h.Players[i].Seat
			return
		}
	}
	h.Stage = Dealing
	if withChips <= 1 || h.Street == River && withChips < in {
		// Nobody can bet any more, and somebody is all in (rule 17).
		h.FaceUp = true
		h.giveBack()
	}
}
