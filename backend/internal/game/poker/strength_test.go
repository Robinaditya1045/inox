package poker

import (
	"math/rand/v2"
	"strings"
	"testing"
)

func TestEveryFiveCardHandIsCountedRight(t *testing.T) {
	counts := map[Strength]int{}
	distinct := map[Strength]bool{}
	var c [5]Card
	for c[0] = 0; c[0] < 52; c[0]++ {
		for c[1] = c[0] + 1; c[1] < 52; c[1]++ {
			for c[2] = c[1] + 1; c[2] < 52; c[2]++ {
				for c[3] = c[2] + 1; c[3] < 52; c[3]++ {
					for c[4] = c[3] + 1; c[4] < 52; c[4]++ {
						s := Evaluate(c[:]...)
						distinct[s] = true
						counts[s>>20]++
					}
				}
			}
		}
	}
	for sort, n := range map[Strength]int{
		straightFlush: 40, fourOfAKind: 624, fullHouse: 3744, flush: 5108, straight: 10200,
		threeOfAKind: 54912, twoPair: 123552, pair: 1098240, highCard: 1302540,
	} {
		if counts[sort] != n {
			t.Errorf("sort %d: %d hands, want %d", sort, counts[sort], n)
		}
	}
	if len(distinct) != 7462 {
		t.Errorf("%d different strengths, want 7462", len(distinct))
	}
}

func TestSevenCardsPlayTheirBestFive(t *testing.T) {
	src := rand.NewPCG(5, 6)
	for range 20_000 {
		deck := Shuffle(src)
		seven := deck[:7]
		var best Strength
		for a := range 7 {
			for b := a + 1; b < 7; b++ {
				var five []Card
				for i, c := range seven {
					if i != a && i != b {
						five = append(five, c)
					}
				}
				best = max(best, Evaluate(five...))
			}
		}
		if got := Evaluate(seven...); got != best {
			t.Fatalf("%v: got %v, best five is %v", seven, got, best)
		}
	}
}

func TestHandsAreCalledWhatPlayersCallThem(t *testing.T) {
	for hand, want := range map[string]string{
		"As Kd":                "Ace high",
		"6s 6d":                "Pair of sixes",
		"Ks Kd 4c 4h 2s":       "Two pair, kings and fours",
		"Ks Kd Kc 4h 2s":       "Three kings",
		"As 2d 3c 4h 5s":       "Straight to the five",
		"Ts Jd Qc Kh As":       "Straight to the ace",
		"Ks 9s 7s 4s 2s":       "Flush, king high",
		"Ks Kd Kc 4h 4s":       "Full house, kings over fours",
		"Ks Kd Kc Kh 4s":       "Four kings",
		"5h 6h 7h 8h 9h":       "Straight flush to the nine",
		"Th Jh Qh Kh Ah":       "Royal flush",
		"2s 2d 2c 9h 9s 9d Ac": "Full house, nines over twos",
	} {
		if got := Evaluate(cards(t, hand)...).String(); got != want {
			t.Errorf("%s is called %q, want %q", hand, got, want)
		}
	}
}

func TestWhichHandWins(t *testing.T) {
	for _, c := range []struct{ name, better, worse string }{
		{"a better fifth card", "Ks Kd 4c 4h Qs", "Kh Kc 4s 4d Js"},
		{"the third pair only lends its card", "As Ad Ks Kd 9c 9h 2s", "Ah Ac Kh Kc 8s 7d 2c"},
		{"the ace is low in a five-high straight", "2s 3d 4c 5h 6s", "As 2d 3c 4h 5s"},
		{"a flush beats a straight", "Ks 9s 7s 4s 2s", "Ts Jd Qc Kh As"},
		{"a full house beats a flush", "2s 2d 2c 3h 3s", "As Ks Qs Js 9s"},
		{"threes over aces beat twos over kings", "3s 3d 3c Ah As", "2s 2d 2c Kh Ks"},
		{"the best five cards of a longer flush", "As 9s 7s 4s 3s 2s", "Ks Qs Js Ts 8s 2s"},
	} {
		if b, w := Evaluate(cards(t, c.better)...), Evaluate(cards(t, c.worse)...); b <= w {
			t.Errorf("%s: %v doesn't beat %v", c.name, b, w)
		}
	}
}

func TestTheSameFiveCardsTie(t *testing.T) {
	board := "Ts Jd Qc Kh As "
	if Evaluate(cards(t, board+"2c 2d")...) != Evaluate(cards(t, board+"9c 9d")...) {
		t.Error("everyone plays the board, but they don't tie")
	}
	if Evaluate(cards(t, "As Ad Ks Kd 9c 9h 2s")...) != Evaluate(cards(t, "Ah Ac Kh Kc 9s 7d 2c")...) {
		t.Error("two pair with the same nine don't tie")
	}
	if strings.Contains(Evaluate(cards(t, "As Kd Qc Jh 9s")...).String(), "traight") {
		t.Error("four to a straight counts as one")
	}
}
