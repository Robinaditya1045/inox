// Package game runs game tables: who sits where, their chips and clocks, and the
// connections everyone plays over. The rules of the one game there is are in poker.
//
// Table is the heart of it and does nothing by itself: it is told who did what and when,
// so all of it can be tested without waiting. A goroutine per table (see Floor) feeds it,
// saves it to Redis before anyone sees a change, and sends everyone what they may see.
package game

import (
	"fmt"

	"github.com/inox/inox/backend/internal/game/poker"
)

// Refusal is why something isn't allowed, in words for the player.
type Refusal = poker.Refusal

func refuse(code, message string, a ...any) error {
	return &Refusal{Code: code, Message: fmt.Sprintf(message, a...)}
}

// Settings are what the host decides about a table. Times are in seconds.
type Settings struct {
	Seats   int  `json:"seats"`
	Small   int  `json:"small"` // the big blind is always twice this
	Ante    int  `json:"ante"`
	Start   int  `json:"start"` // chips everyone begins with, and tops up to
	Rebuys  bool `json:"rebuys"`
	Approve bool `json:"approve"` // the host lets each person sit, at a private table
	Act     int  `json:"act"`     // to decide
	Bank    int  `json:"bank"`    // extra time per person and session
	Pause   int  `json:"pause"`   // between hands
}

// Defaults are a friendly game: 100 big blinds each and half a minute to think.
func Defaults() Settings {
	return Settings{Seats: 6, Small: 5, Start: 1000, Rebuys: true, Act: 30, Bank: 60, Pause: 5}
}

func (s Settings) big() int { return 2 * s.Small }

func (s Settings) stakes() poker.Stakes {
	return poker.Stakes{Small: s.Small, Big: s.big(), Ante: s.Ante}
}

// Check refuses settings nobody could play with.
func (s Settings) Check() error {
	for _, c := range []struct {
		what      string
		n         int
		low, high int
	}{
		{"A table has %d to %d seats.", s.Seats, 2, poker.MaxPlayers},
		{"The small blind can be %d to %d.", s.Small, 1, 500},
		{"The ante can be %d to %d.", s.Ante, 0, s.big()},
		{"With these blinds, starting chips can be %d to %d.", s.Start, 20 * s.big(), 500 * s.big()},
		{"The time to act can be %d to %d seconds.", s.Act, 15, 60},
		{"The time bank can be %d to %d seconds.", s.Bank, 0, 120},
		{"The next hand can start after %d to %d seconds.", s.Pause, 3, 15},
	} {
		if c.n < c.low || c.n > c.high {
			return refuse("settings", c.what, c.low, c.high)
		}
	}
	return nil
}
