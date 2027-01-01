package poker

import (
	"encoding/json"
	"math/rand/v2"
	"testing"
)

// cards reads "As Kd Th".
func cards(t testing.TB, s string) []Card {
	t.Helper()
	var out []Card
	for i := 0; i < len(s); i += 3 {
		c, err := ParseCard(s[i:min(i+2, len(s))])
		if err != nil {
			t.Fatal(err)
		}
		out = append(out, c)
	}
	return out
}

func TestEveryCardSurvivesItsName(t *testing.T) {
	names := map[string]bool{}
	for c := Card(0); c < 52; c++ {
		back, err := ParseCard(c.String())
		if err != nil || back != c {
			t.Fatalf("%q came back as %v, %v", c.String(), back, err)
		}
		names[c.String()] = true
	}
	if len(names) != 52 {
		t.Fatalf("52 cards have %d names", len(names))
	}
	ks := cards(t, "Ks")[0]
	if ks.Rank() != 13 || ks.Suit() != 3 {
		t.Fatalf("Ks has rank %d and suit %d", ks.Rank(), ks.Suit())
	}
}

func TestACardIsItsNameInJSON(t *testing.T) {
	in := cards(t, "Th 2c")
	b, err := json.Marshal(in)
	if err != nil || string(b) != `["Th","2c"]` {
		t.Fatalf("got %s, %v", b, err)
	}
	var out []Card
	if err := json.Unmarshal(b, &out); err != nil || out[0] != in[0] || out[1] != in[1] {
		t.Fatalf("got %v, %v", out, err)
	}
	if err := json.Unmarshal([]byte(`["Zz"]`), &out); err == nil {
		t.Fatal("a card that doesn't exist was accepted")
	}
}

func TestParseCardRefusesWhatIsntACard(t *testing.T) {
	for _, s := range []string{"", "K", "Kx", "1s", "Kss", "sK"} {
		if c, err := ParseCard(s); err == nil {
			t.Errorf("%q became %v", s, c)
		}
	}
}

func TestAShuffleHoldsEveryCardOnce(t *testing.T) {
	for _, src := range []rand.Source{rand.NewPCG(1, 2), Secure()} {
		seen := map[Card]bool{}
		for _, c := range Shuffle(src) {
			seen[c] = true
		}
		if len(seen) != 52 {
			t.Fatalf("%d different cards", len(seen))
		}
	}
}

func TestTheSameSeedGivesTheSameDeck(t *testing.T) {
	if Shuffle(rand.NewPCG(7, 7)) != Shuffle(rand.NewPCG(7, 7)) {
		t.Fatal("two decks from one seed differ")
	}
	if Shuffle(Secure()) == Shuffle(Secure()) {
		t.Fatal("two real shuffles are the same")
	}
}

func TestEveryCardIsEquallyLikelyOnTop(t *testing.T) {
	src := rand.NewPCG(3, 4)
	var top [52]int
	for range 52_000 {
		top[Shuffle(src)[0]]++
	}
	for c, n := range top {
		if n < 850 || n > 1150 {
			t.Errorf("%v was on top %d times of 52,000", Card(c), n)
		}
	}
}
