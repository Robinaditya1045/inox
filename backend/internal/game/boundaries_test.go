package game

import (
	"os/exec"
	"slices"
	"strings"
	"testing"
)

// The games program stays small by leaving the rest of Inox alone, and a fault in either
// stays on its own side. Adding an import that breaks this fails here rather than in a year.
func TestTheProgramsShareNoCodeTheyShouldNot(t *testing.T) {
	const inox = "github.com/inox/inox/backend/"
	deps := func(pkg string) []string {
		t.Helper()
		out, err := exec.Command("go", "list", "-deps", inox+pkg).Output()
		if err != nil {
			t.Fatalf("go list %s: %v", pkg, err)
		}
		return strings.Fields(string(out))
	}
	for _, c := range []struct {
		pkg string
		not []string
	}{
		// Rooms, voice and films are the main backend's; games hears of them over Redis and Postgres.
		{"cmd/games", []string{inox + "internal/ws", inox + "internal/sfu", inox + "internal/media", inox + "internal/live", inox + "internal/storage", inox + "internal/app", "github.com/pion/webrtc/v4"}},
		{"cmd/server", []string{inox + "internal/game", inox + "internal/game/poker"}},
		{"cmd/worker", []string{inox + "internal/game", inox + "internal/game/poker"}},
	} {
		all := deps(c.pkg)
		for _, no := range c.not {
			if slices.Contains(all, no) {
				t.Errorf("%s uses %s", c.pkg, no)
			}
		}
	}
	// The rules of poker know nothing of tables, people or time.
	out, err := exec.Command("go", "list", "-f", `{{join .Imports "\n"}}`, inox+"internal/game/poker").Output()
	if err != nil {
		t.Fatal(err)
	}
	for _, dep := range strings.Fields(string(out)) {
		if strings.HasPrefix(dep, inox) || dep == "time" || dep == "net/http" {
			t.Errorf("the rules of poker use %s", dep)
		}
	}
}
