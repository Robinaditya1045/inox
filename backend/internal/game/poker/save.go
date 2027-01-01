package poker

import (
	"encoding/json"
	"errors"
	"slices"
)

// saved is a hand with its hidden cards.
type saved struct {
	Hand
	Holes  [][2]Card `json:"holes"`
	Coming []Card    `json:"coming"`
}

// Save writes down everything, hidden cards included, so it must never reach a browser.
func (h Hand) Save() ([]byte, error) {
	return json.Marshal(saved{Hand: h, Holes: h.holes, Coming: h.coming})
}

// Load brings a saved hand back exactly as it was.
func Load(b []byte) (Hand, error) {
	var s saved
	if err := json.Unmarshal(b, &s); err != nil {
		return Hand{}, err
	}
	if len(s.Players) < 2 || len(s.Holes) != len(s.Players) || len(s.Coming)+len(s.Board) != 5 {
		return Hand{}, errors.New("not a whole hand")
	}
	h := s.Hand
	if (h.Stage == Betting) != (h.index(h.Turn) >= 0) || (h.Stage == Over) != (h.Result != nil) {
		return Hand{}, errors.New("a hand that waits for nobody")
	}
	h.hidden = &hidden{s.Holes, s.Coming}
	return h, nil
}

// Seen is the cards somebody can see, by seat: their own, and any that are face up. A
// viewer who isn't playing is Nobody.
func (h Hand) Seen(viewer int) map[int][2]Card {
	seen := map[int][2]Card{}
	for i, p := range h.Players {
		if p.Seat == viewer || h.shown(p) {
			seen[p.Seat] = h.holes[i]
		}
	}
	return seen
}

func (h *Hand) shown(p Player) bool {
	return h.FaceUp && !p.Folded || h.Result != nil && slices.Contains(h.Result.Shown, p.Seat)
}

// Name is what a player has so far, like "Three kings". It gives their cards away, so it
// is only for themselves, or for everyone once their hand is shown.
func (h Hand) Name(seat int) string {
	i := h.index(seat)
	if i < 0 {
		return ""
	}
	return h.strength(i).String()
}

// Hole is a player's two cards, for the record of finished hands. Never for a browser:
// use Seen for that.
func (h Hand) Hole(seat int) [2]Card {
	return h.holes[h.index(seat)]
}
