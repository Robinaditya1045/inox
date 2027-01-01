package game

import (
	"fmt"
	"strings"
)

// Access says who can see Games while it is being tested on the real server.
type Access struct {
	everyone bool
	testers  map[string]bool
}

// ParseAccess reads the GAMES_ACCESS setting: "off" or nothing, "on", or "testers", who
// are then listed by username in GAMES_TESTERS. Anything else is an error rather than a
// guess, since one of the guesses would be to let everybody in.
func ParseAccess(mode, testers string) (Access, error) {
	switch strings.ToLower(strings.TrimSpace(mode)) {
	case "", "off":
		return Access{}, nil
	case "on":
		return Access{everyone: true}, nil
	case "testers":
		a := Access{testers: map[string]bool{}}
		for _, name := range strings.Split(testers, ",") {
			if name = strings.ToLower(strings.TrimSpace(name)); name != "" {
				a.testers[name] = true
			}
		}
		return a, nil
	}
	return Access{}, fmt.Errorf("GAMES_ACCESS is %q, want off, testers or on", mode)
}

// Allows says whether somebody can see Games.
func (a Access) Allows(username string) bool {
	return a.everyone || a.testers[strings.ToLower(username)]
}
