package poker

import (
	"math/bits"
	"strings"
)

// Strength says how good a hand is. The bigger one wins, and equal ones split.
//
// The sort of hand is in the bits from 20 up, then up to five ranks of four bits each,
// the most important first.
type Strength int32

const (
	highCard Strength = iota
	pair
	twoPair
	threeOfAKind
	straight
	flush
	fullHouse
	fourOfAKind
	straightFlush
)

// Evaluate finds the best five cards among one to seven.
func Evaluate(cards ...Card) Strength {
	var count [15]int
	var suits [4]uint16 // bit 14 is the ace, bit 2 the two
	var all uint16
	for _, c := range cards {
		count[c.Rank()]++
		suits[c.Suit()] |= 1 << c.Rank()
		all |= 1 << c.Rank()
	}

	var suited uint16
	for _, s := range suits {
		if bits.OnesCount16(s) >= 5 {
			suited = s
		}
	}
	if top := straightTop(suited); top > 0 {
		return strength(straightFlush, top)
	}

	// Ranks that come four, three and two times, the best first.
	var quads, trips, trips2, pair1, pair2 int
	for r := 14; r >= 2; r-- {
		switch {
		case count[r] == 4 && quads == 0:
			quads = r
		case count[r] == 3 && trips == 0:
			trips = r
		case count[r] == 3 && trips2 == 0:
			trips2 = r
		case count[r] == 2 && pair1 == 0:
			pair1 = r
		case count[r] == 2 && pair2 == 0:
			pair2 = r
		}
	}

	if quads > 0 {
		return strength(fourOfAKind, quads).with(all, 1, quads)
	}
	if second := max(trips2, pair1); trips > 0 && second > 0 {
		return strength(fullHouse, trips, second)
	}
	if suited > 0 {
		return strength(flush).with(suited, 5)
	}
	if top := straightTop(all); top > 0 {
		return strength(straight, top)
	}
	switch {
	case trips > 0:
		return strength(threeOfAKind, trips).with(all, 2, trips)
	case pair2 > 0:
		return strength(twoPair, pair1, pair2).with(all, 1, pair1, pair2)
	case pair1 > 0:
		return strength(pair, pair1).with(all, 3, pair1)
	}
	return strength(highCard).with(all, 5)
}

func strength(sort Strength, ranks ...int) Strength {
	s := sort << 20
	for i, r := range ranks {
		s |= Strength(r) << (16 - 4*i)
	}
	return s
}

// with adds the n highest ranks in the set, leaving out those already used.
func (s Strength) with(set uint16, n int, used ...int) Strength {
	for _, r := range used {
		set &^= 1 << r
	}
	for i := len(used); n > 0 && set > 0; i, n = i+1, n-1 {
		top := bits.Len16(set) - 1
		s |= Strength(top) << (16 - 4*i)
		set &^= 1 << top
	}
	return s
}

// straightTop is the highest card of the best straight in the set, or 0. The ace also
// counts as a one, which makes five the highest card of the lowest straight.
func straightTop(set uint16) int {
	if set&(1<<14) != 0 {
		set |= 1 << 1
	}
	for top := 14; top >= 5; top-- {
		if set>>(top-4)&0b11111 == 0b11111 {
			return top
		}
	}
	return 0
}

var rankNames = [15]string{
	2: "two", 3: "three", 4: "four", 5: "five", 6: "six", 7: "seven", 8: "eight",
	9: "nine", 10: "ten", 11: "jack", 12: "queen", 13: "king", 14: "ace",
}

func several(rank int) string {
	if rank == 6 {
		return "sixes"
	}
	return rankNames[rank] + "s"
}

// String is what a player would call the hand: "Three kings".
func (s Strength) String() string {
	first, second := int(s>>16&15), int(s>>12&15)
	switch s >> 20 {
	case pair:
		return "Pair of " + several(first)
	case twoPair:
		return "Two pair, " + several(first) + " and " + several(second)
	case threeOfAKind:
		return "Three " + several(first)
	case straight:
		return "Straight to the " + rankNames[first]
	case flush:
		return "Flush, " + rankNames[first] + " high"
	case fullHouse:
		return "Full house, " + several(first) + " over " + several(second)
	case fourOfAKind:
		return "Four " + several(first)
	case straightFlush:
		if first == 14 {
			return "Royal flush"
		}
		return "Straight flush to the " + rankNames[first]
	}
	name := rankNames[first]
	return strings.ToUpper(name[:1]) + name[1:] + " high"
}
