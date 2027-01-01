package poker

import (
	"math"
	"math/rand/v2"
	"reflect"
	"slices"
	"strconv"
	"sync"
	"testing"
)

// Twenty thousand hands nobody thought of, checked after every move. A failure names its
// seed, which plays the same hand again.
func TestRandomHands(t *testing.T) {
	const hands, parts = 20_000, 8
	var mu sync.Mutex
	ended := map[string]int{}
	t.Run("play", func(t *testing.T) {
		for part := range uint64(parts) {
			t.Run(strconv.Itoa(int(part)), func(t *testing.T) {
				t.Parallel()
				mine := map[string]int{}
				for seed := part; seed < hands; seed += parts {
					playRandomHand(t, seed, mine)
					if t.Failed() {
						t.Fatalf("seed %d", seed)
					}
				}
				mu.Lock()
				defer mu.Unlock()
				for how, n := range mine {
					ended[how] += n
				}
			})
		}
	})
	// If nearly every hand ended the same way, the test would prove little.
	for _, how := range []string{"folds", "showdown", "side pots", "split", "all in", "left", "returned"} {
		if ended[how] < 500 {
			t.Errorf("only %d hands with %s", ended[how], how)
		}
	}
	t.Log(ended)
}

func playRandomHand(t *testing.T, seed uint64, ended map[string]int) {
	rng := rand.New(rand.NewPCG(seed, 99))
	h := dealRandom(t, rng)
	total := 0
	for _, p := range h.Players {
		total += p.Start
	}
	careful := rng.IntN(10) == 0 // also try every option, and restart after every move
	left := false
	for step := 0; h.Stage != Over; step++ {
		if step > 400 {
			t.Errorf("the hand doesn't end")
			return
		}
		checkHand(t, h, total)
		if careful {
			checkOptions(t, h)
			back := reload(t, h)
			if !reflect.DeepEqual(back, h) {
				t.Errorf("a restart changed the hand")
			}
			if found := leaks(t, h); found != "" {
				t.Error(found)
			}
			h = back
		}
		if t.Failed() {
			return
		}
		switch {
		case rng.IntN(40) == 0:
			h, left = h.Leave(h.Players[rng.IntN(len(h.Players))].Seat), true
		case h.Stage == Dealing:
			h = h.Next()
		default:
			next, err := h.Act(h.Turn, randomAction(rng, h.Options()))
			if err != nil {
				t.Errorf("a legal move was refused: %v", err)
				return
			}
			h = next
		}
	}
	checkHand(t, h, total)
	checkWinnings(t, h)

	count := func(how string, yes bool) {
		if yes {
			ended[how]++
		}
	}
	count("folds", len(h.Result.Shown) == 0)
	count("showdown", len(h.Result.Shown) > 0)
	count("side pots", len(h.Result.Pots) > 1)
	count("split", slices.ContainsFunc(h.Result.Pots, func(p Pot) bool { return len(p.Wins) > 1 }))
	count("all in", h.FaceUp)
	count("left", left)
	count("returned", h.Returned != nil)
}

func dealRandom(t *testing.T, rng *rand.Rand) Hand {
	small := 1 + rng.IntN(50)
	s := Stakes{Small: small, Big: 2 * small}
	if rng.IntN(3) == 0 {
		s.Ante = 1 + rng.IntN(s.Big)
	}
	var sitters []Sitter
	var entries []Entry
	deep := []int{2 * s.Big, 10 * s.Big, 60 * s.Big, 300 * s.Big}[rng.IntN(4)]
	for _, seat := range rng.Perm(9)[:2+rng.IntN(8)] {
		sitters = append(sitters, Sitter{Seat: seat, In: true})
		entries = append(entries, Entry{Seat: seat, Stack: 1 + rng.IntN(deep)})
	}
	l, _ := FirstLineup(9, rng.IntN(9), sitters)
	for i := range entries {
		// Somebody who posts, even on the small blind's seat.
		entries[i].Posts = len(entries) > 2 && entries[i].Seat != l.Big && rng.IntN(10) == 0
	}
	h, err := Deal(s, l.Positions, entries, Shuffle(rand.NewPCG(rng.Uint64(), 1)))
	if err != nil {
		t.Fatal(err)
	}
	return h
}

func randomAction(rng *rand.Rand, o Options) Action {
	roll := rng.IntN(100)
	switch {
	case o.Max > 0 && roll < 4:
		return Action{Kind: AllIn}
	case o.Max > 0 && roll < 30:
		most := min(o.Max, o.Min+rng.IntN(3*o.Min+1))
		return Action{Kind: Raise, To: o.Min + rng.IntN(most-o.Min+1)}
	case o.Check:
		return Action{Kind: Check}
	case roll < 50:
		return Action{Kind: Fold}
	}
	return Action{Kind: Call}
}

func checkHand(t *testing.T, h Hand, total int) {
	t.Helper()
	stacks, middle, in, withChips, highest := 0, 0, 0, 0, 0
	for _, p := range h.Players {
		if p.Stack < 0 || p.Bet < 0 || p.In < p.Bet && h.Stage != Over {
			t.Errorf("impossible chips: %+v", p)
		}
		stacks += p.Stack
		middle += p.In
		if !p.Folded {
			in++
			highest = max(highest, p.Bet)
			if p.Stack > 0 {
				withChips++
			}
		}
	}
	if h.Stage == Over {
		if stacks != total {
			t.Errorf("%d chips at the end of a hand that began with %d", stacks, total)
		}
		return
	}
	if stacks+middle != total {
		t.Errorf("%d chips in stacks and %d in the middle, out of %d", stacks, middle, total)
	}
	pots := 0
	for _, p := range h.Pots() {
		pots += p.Amount
		if len(p.Seats) == 0 {
			t.Errorf("a pot nobody can win: %+v", h.Pots())
		}
	}
	if pots != middle {
		t.Errorf("the pots hold %d of %d", pots, middle)
	}
	if want := map[Street]int{Preflop: 0, Flop: 3, Turn: 4, River: 5}[h.Street]; len(h.Board) != want || len(h.coming) != 5-want {
		t.Errorf("%d cards on the %s", len(h.Board), h.Street)
	}
	if in < 2 {
		t.Errorf("%d players left, but the hand goes on", in)
	}
	switch h.Stage {
	case Betting:
		p := player(h, h.Turn)
		if p.Folded || p.Stack == 0 || h.FaceUp {
			t.Errorf("turn of %+v, face up %v", p, h.FaceUp)
		}
	case Dealing:
		if h.Turn != Nobody || h.FaceUp != (withChips < 2 || h.Street == River && withChips < in) {
			t.Errorf("turn %d, face up %v with %d players who have chips", h.Turn, h.FaceUp, withChips)
		}
		for _, p := range h.Players {
			if !h.FaceUp && !p.Folded && p.Stack > 0 && (p.Bet != h.Bet || !p.Acted) {
				t.Errorf("the round ended before %+v matched %d", p, h.Bet)
			}
			if !p.Folded && p.Stack > 0 && p.Bet < highest {
				t.Errorf("%+v didn't match the highest bet still in, %d", p, highest)
			}
		}
	}
}

// checkOptions tries everything the player whose turn it is is offered, and what is just
// outside it.
func checkOptions(t *testing.T, h Hand) {
	t.Helper()
	if h.Stage != Betting {
		return
	}
	o := h.Options()
	p := player(h, h.Turn)
	try := func(a Action, allowed bool) {
		t.Helper()
		if _, err := h.Act(h.Turn, a); (err == nil) != allowed {
			t.Errorf("%+v with %+v: %v", a, o, err)
		}
	}
	try(Action{Kind: Fold}, true)
	try(Action{Kind: Check}, o.Check)
	try(Action{Kind: Call}, !o.Check)
	try(Action{Kind: AllIn}, o.Max > 0 || o.Call == p.Stack)
	if o.Check != (o.Call == 0) || o.Call > p.Stack {
		t.Errorf("options %+v for %+v", o, p)
	}
	if o.Max == 0 {
		try(Action{Kind: Raise, To: h.Bet + h.Raise}, false)
		return
	}
	if o.Max != p.Bet+p.Stack || o.Min > o.Max || o.Min < min(o.Max, h.Bet+h.Stakes.Big) {
		t.Errorf("options %+v for %+v", o, p)
	}
	for _, to := range []int{o.Min, o.Max, o.Half, o.Pot} {
		try(Action{Kind: Raise, To: to}, true)
	}
	try(Action{Kind: Raise, To: o.Min - 1}, false)
	try(Action{Kind: Raise, To: o.Max + 1}, false)
}

// checkWinnings works out who wins what in another way, without making pots: the best
// hands take from everybody as much as they put in themselves, then the next best take
// from what is left.
func checkWinnings(t *testing.T, h Hand) {
	t.Helper()
	n := len(h.Players)
	remaining := make([]float64, n)
	want := make([]float64, n)
	strength := make([]Strength, n)
	var still []int
	most, secondMost := 0, 0
	for i, p := range h.Players {
		if p.In > most {
			most, secondMost = p.In, most
		} else {
			secondMost = max(secondMost, p.In)
		}
		if !p.Folded {
			still = append(still, i)
			strength[i] = Evaluate(append(h.holes[i][:], h.Board...)...)
			if len(h.Board) < 5 {
				strength[i] = 1 // everybody else folded before the river
			}
		}
	}
	// Only a blind can stay in the middle unmatched: it was lost when its player left, or
	// wins itself back when everybody else folded before paying anything.
	for _, p := range h.Players {
		if p.In > secondMost && secondMost > 0 && !(p.Folded && p.In <= h.forced(p.Seat)) {
			t.Errorf("nobody matched %d chips of seat %d, and they didn't go back", p.In-secondMost, p.Seat)
		}
	}
	cap := 0
	for _, i := range still {
		cap = max(cap, h.Players[i].In)
	}
	// Players who got up after matching each other above anyone still in. That belongs to
	// whoever had the chips to match it too, or else to whoever wins the last pot.
	surplus := 0.0
	for i, p := range h.Players {
		remaining[i] = float64(min(p.In, cap))
		surplus += float64(p.In) - remaining[i]
	}
	byStrength := slices.Clone(still)
	slices.SortFunc(byStrength, func(a, b int) int {
		if strength[a] != strength[b] {
			return int(strength[b] - strength[a])
		}
		return h.Players[a].In - h.Players[b].In
	})
	taken := 0.0 // everybody's chips up to here are gone, to better hands
	for len(byStrength) > 0 {
		group := 1
		for group < len(byStrength) && strength[byStrength[group]] == strength[byStrength[0]] {
			group++
		}
		for k, i := range byStrength[:group] {
			step := max(0, float64(h.Players[i].In)-taken)
			pool := 0.0
			for j := range remaining {
				part := min(remaining[j], step)
				remaining[j] -= part
				pool += part
			}
			for _, sharer := range byStrength[k:group] {
				want[sharer] += pool / float64(group-k)
			}
			taken += step
		}
		byStrength = byStrength[group:]
	}
	if surplus > 0 {
		hadChips := func(i int) bool { return h.Players[i].Start > h.Players[i].In }
		anyHad := slices.ContainsFunc(still, hadChips)
		var best []int
		for _, i := range still {
			if anyHad && !hadChips(i) || h.Players[i].In < cap {
				continue
			}
			if len(best) > 0 && strength[i] > strength[best[0]] {
				best = nil
			}
			if len(best) == 0 || strength[i] == strength[best[0]] {
				best = append(best, i)
			}
		}
		for _, i := range best {
			want[i] += surplus / float64(len(best))
		}
	}

	got := make([]float64, n)
	for _, pot := range h.Result.Pots {
		for _, w := range pot.Wins {
			got[h.index(w.Seat)] += float64(w.Amount)
		}
	}
	for i, p := range h.Players {
		// Each pot can have one odd chip for somebody.
		if math.Abs(got[i]-want[i]) >= float64(len(h.Result.Pots)) {
			t.Errorf("seat %d won %v, want %v: %+v, %+v", p.Seat, got[i], want[i], h.Result.Pots, h.Players)
		}
	}
}
