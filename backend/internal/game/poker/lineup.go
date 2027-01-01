package poker

import "slices"

// Positions says who has the button and the blinds, by seat number. The button and the
// small blind can be on a seat nobody plays from: the big blind moves to the next player
// every hand, and they follow behind it whoever has left.
type Positions struct {
	Button int `json:"button"`
	Small  int `json:"small"`
	Big    int `json:"big"`
}

// Sitter is somebody at the table between two hands.
type Sitter struct {
	Seat  int
	In    bool // has chips and isn't sitting out
	Owes  bool // sat down, or came back, after the big blind had passed them
	Posts bool // has chosen to pay a big blind now instead of waiting for it
}

// Lineup is who plays a hand, and from where.
type Lineup struct {
	Positions
	Dealt  []int // the seats in the hand, lowest first
	Posts  []int // of those, who pays a big blind to join
	Missed []int // seats the big blind passed while their player sat out: they owe one now
}

// FirstLineup starts a table off. The button goes to the first player from the given
// seat on, and nobody owes anything. It is false if fewer than two can play.
func FirstLineup(seats, button int, sitters []Sitter) (Lineup, bool) {
	l := Lineup{Dealt: playing(sitters, func(s Sitter) bool { return s.In })}
	if len(l.Dealt) < 2 {
		return Lineup{}, false
	}
	l.Button = firstIn(seats, button, sitters)
	l.Small = firstIn(seats, l.Button+1, sitters)
	l.Big = firstIn(seats, l.Small+1, sitters)
	if len(l.Dealt) == 2 {
		l.Small, l.Big = l.Button, l.Small
	}
	return l, true
}

// NextLineup moves the button and the blinds on. It is false if fewer than two can play.
func NextLineup(seats int, prev Positions, sitters []Sitter) (Lineup, bool) {
	everyone := playing(sitters, func(s Sitter) bool { return s.In })
	if len(everyone) < 2 {
		return Lineup{}, false
	}

	var l Lineup
	l.Big = firstIn(seats, prev.Big+1, sitters)
	if l.Big < 0 {
		return Lineup{}, false // everyone sits outside a table this size
	}
	for _, s := range sitters {
		if !s.In && passed(seats, prev.Big, s.Seat, l.Big) {
			l.Missed = append(l.Missed, s.Seat)
		}
	}
	slices.Sort(l.Missed)

	l.Posts = playing(sitters, func(s Sitter) bool { return s.In && s.Owes && s.Posts && s.Seat != l.Big })
	l.Dealt = playing(sitters, func(s Sitter) bool { return s.In && (!s.Owes || s.Posts || s.Seat == l.Big) })
	if len(everyone) == 2 || len(l.Dealt) < 2 {
		// Waiting for the blind would leave nobody to play with, so nobody owes one.
		l.Dealt, l.Posts = everyone, nil
	}

	if len(l.Dealt) == 2 {
		l.Button = l.Dealt[0]
		if l.Button == l.Big {
			l.Button = l.Dealt[1]
		}
		l.Small = l.Button
		return l, true
	}
	l.Small = prev.Big
	l.Button = buttonBefore(seats, l, prev.Small)
	return l, true
}

// buttonBefore gives the button to the last player before the small blind, leaving out
// those paying to join, and never goes back further than the last small blind's seat. If
// everybody there has gone it lands on the empty seat right before the small blind, so
// that whoever sits down isn't caught between the two (rule 36-B).
func buttonBefore(seats int, l Lineup, lastSmall int) int {
	before := func(seat int) int { return (seat + seats - 1) % seats }
	for seat := before(l.Small); seat != l.Big; seat = before(seat) {
		if slices.Contains(l.Dealt, seat) && !slices.Contains(l.Posts, seat) {
			return seat
		}
		if seat == lastSmall {
			break
		}
	}
	return before(l.Small)
}

func playing(sitters []Sitter, keep func(Sitter) bool) []int {
	var seats []int
	for _, s := range sitters {
		if keep(s) {
			seats = append(seats, s.Seat)
		}
	}
	slices.Sort(seats)
	return seats
}

// firstIn is the first seat going round from the given one, itself included, whose
// player is in. There always is one where it's called.
func firstIn(seats, from int, sitters []Sitter) int {
	for i := range seats {
		seat := (from + i) % seats
		if slices.ContainsFunc(sitters, func(s Sitter) bool { return s.In && s.Seat == seat }) {
			return seat
		}
	}
	return -1
}

// passed says whether going round from one seat to another goes past a third.
func passed(seats, from, seat, to int) bool {
	steps := func(to int) int { return (to - from + seats) % seats }
	return steps(seat) > 0 && steps(seat) < steps(to)
}
