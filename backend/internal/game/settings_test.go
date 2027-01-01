package game

import "testing"

func TestSettingsLimits(t *testing.T) {
	if err := Defaults().Check(); err != nil {
		t.Fatalf("the defaults are refused: %v", err)
	}
	if d := Defaults(); d != (Settings{Seats: 6, Small: 5, Ante: 0, Start: 1000, Act: 30, Bank: 60, Pause: 5, Rebuys: true}) {
		t.Errorf("defaults are %+v", d)
	}
	for _, c := range []struct {
		name     string
		low, top int
		set      func(*Settings, int)
	}{
		{"seats", 2, 9, func(s *Settings, n int) { s.Seats = n }},
		{"small blind", 1, 500, func(s *Settings, n int) { s.Small, s.Start = n, 100*2*max(n, 1) }},
		{"ante", 0, 10, func(s *Settings, n int) { s.Ante = n }},
		{"starting chips", 200, 5000, func(s *Settings, n int) { s.Start = n }},
		{"time to act", 15, 60, func(s *Settings, n int) { s.Act = n }},
		{"time bank", 0, 120, func(s *Settings, n int) { s.Bank = n }},
		{"pause", 3, 15, func(s *Settings, n int) { s.Pause = n }},
	} {
		for n, ok := range map[int]bool{c.low - 1: false, c.low: true, c.top: true, c.top + 1: false} {
			s := Defaults()
			c.set(&s, n)
			if err := s.Check(); (err == nil) != ok {
				t.Errorf("%s of %d: %v", c.name, n, err)
			}
		}
	}
}

func TestAccess(t *testing.T) {
	for _, c := range []struct {
		mode, testers string
		user          string
		allowed       bool
	}{
		{"", "robin", "robin", false},
		{"off", "robin", "robin", false},
		{"on", "", "anybody", true},
		{" Testers ", " Robin, asha ,,", "robin", true},
		{"testers", "robin,asha", "ASHA", true},
		{"testers", "robin,asha", "mallory", false},
		{"testers", "robin,,asha", "", false},
		{"testers", "", "robin", false},
	} {
		a, err := ParseAccess(c.mode, c.testers)
		if err != nil {
			t.Fatalf("%q: %v", c.mode, err)
		}
		if a.Allows(c.user) != c.allowed {
			t.Errorf("%q with testers %q: %q allowed is %v", c.mode, c.testers, c.user, !c.allowed)
		}
	}
	if _, err := ParseAccess("yes", ""); err == nil {
		t.Error("an unknown setting was accepted")
	}
}
