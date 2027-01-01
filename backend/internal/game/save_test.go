package game

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"os"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/game/poker"
	"github.com/redis/go-redis/v9"
)

// restart is the games program stopping and starting again some time later.
func (e *evening) restart(down time.Duration) {
	e.t.Helper()
	b, err := e.Save(e.now)
	e.ok(err)
	e.now = e.now.Add(down)
	source := e.source
	e.Table, err = LoadTable(b, e.now)
	e.ok(err)
	e.source = source
}

// back is people connecting again.
func (e *evening) back(people ...string) {
	for i, name := range people {
		role := domain.RoleMember
		if i == 0 && name == "robin" {
			role = domain.RoleOwner
		}
		e.Arrive(Person{ID: name, Name: name}, role, e.now)
	}
	e.Advance(e.now)
}

func TestAHandSurvivesARestartAtEveryStep(t *testing.T) {
	names := []string{"robin", "asha", "mei", "tom"}
	play := func(seed uint64, restarts bool) []byte {
		rng := rand.New(rand.NewPCG(seed, 5))
		e := newEvening(t, Defaults(), names...)
		e.source = rand.NewPCG(seed, 6)
		for i, n := range names {
			e.ok(e.Sit(n, i, true, e.now))
		}
		e.ok(e.Host("robin", HostCommand{Do: "start"}, e.now))
		e.Session.ID = "one"
		for e.Number < 5 {
			if e.turn() == "" {
				e.wait(700 * time.Millisecond)
			} else {
				kinds := []poker.Kind{poker.Fold, poker.Check, poker.Call, poker.Call, poker.Call, poker.AllIn}
				_ = e.Act(e.turn(), e.Number, e.Turn, poker.Action{Kind: kinds[rng.IntN(6)]}, e.now)
				e.wait(time.Duration(rng.IntN(8000)) * time.Millisecond)
			}
			if n := names[rng.IntN(len(names))]; rng.IntN(4) == 0 {
				_ = e.TopUp(n, e.now)
			}
			e.Advance(e.now)
			if restarts {
				e.restart(0)
				e.back(names...)
			}
		}
		b, err := e.Save(e.now)
		e.ok(err)
		return b
	}
	for seed := range uint64(40) {
		if straight, restarted := play(seed, false), play(seed, true); !bytes.Equal(straight, restarted) {
			at := 0
			for straight[at] == restarted[at] {
				at++
			}
			t.Fatalf("seed %d ends differently:\n%.200s\n%.200s", seed, straight[max(0, at-50):], restarted[max(0, at-50):])
		}
	}
}

func TestDowntimeCostsNobodyTime(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	e.Arrive(Person{ID: "tom", Name: "tom"}, domain.RoleMember, e.now)
	e.Depart("mei", e.now)
	e.wait(40 * time.Second) // ten seconds into the bank
	who := e.turn()
	e.restart(5 * time.Minute)
	if c := e.View("tom", e.now).Clock; c.Left != 0 || c.Bank != 50_000 {
		t.Errorf("while waiting: %+v", c)
	}
	e.now = e.now.Add(8 * time.Second)
	e.back("robin", "asha")
	if e.turn() != who || e.frozen() {
		t.Fatalf("turn of %q, frozen %v", e.turn(), e.frozen())
	}
	if c := e.View("tom", e.now).Clock; c.Left != 0 || c.Bank != 50_000 {
		t.Errorf("afterwards: %+v", c)
	}
	// Mei had been gone for 40 seconds, and has 9 minutes and 20 seconds left.
	at := e.seatOf("mei")
	e.ok(e.Host("robin", HostCommand{Do: "pause"}, e.now))
	e.wait(9*time.Minute + 19*time.Second)
	if e.Seats[at] == nil {
		t.Error("mei's seat went early")
	}
	e.wait(2 * time.Second)
	if e.Seats[at] != nil {
		t.Errorf("mei's seat is still held: %+v", e.Seats[at])
	}
}

func TestTheTableWaitsForPlayersToComeBack(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	who := e.turn()
	e.restart(time.Second)
	call := poker.Action{Kind: poker.Call}
	e.back("robin", "watcher")
	e.refused(e.Act(who, e.Number, e.Turn, call, e.now), "back")
	s := e.View("robin", e.now)
	if s.Frozen == nil || !slices.Equal(s.Frozen.Missing, []string{"asha", "mei"}) || s.Frozen.Left != 30_000 || s.Me.Options != nil {
		t.Errorf("frozen %+v, options %+v", s.Frozen, s.Me.Options)
	}
	e.back("asha", "mei")
	if e.frozen() || e.View("robin", e.now).Frozen != nil {
		t.Fatal("everyone is back")
	}
	e.ok(e.Act(who, e.Number, e.Turn, call, e.now))

	// Somebody who doesn't come back holds the table up for half a minute, no longer.
	e.restart(time.Second)
	e.back("robin", "asha")
	e.wait(29 * time.Second)
	if !e.frozen() {
		t.Error("didn't wait")
	}
	e.wait(time.Second)
	if e.frozen() {
		t.Error("still waiting")
	}

	// Getting up is allowed meanwhile, and the next player's clock is a whole one.
	e.restart(time.Second)
	who = e.turn()
	e.back(who)
	e.now = e.now.Add(10 * time.Second)
	e.ok(e.Stand(who, e.now))
	e.back("robin", "asha", "mei")
	if c := e.View("robin", e.now).Clock; e.frozen() || e.playing() && (e.turn() == who || c.Left != 30_000) {
		t.Errorf("turn of %q, clock %+v", e.turn(), c)
	}

	// A table nobody was at has nobody to wait for.
	e = dealt(t, Defaults(), "robin", "asha")
	e.Depart("robin", e.now)
	e.Depart("asha", e.now)
	e.restart(time.Second)
	e.Advance(e.now)
	if e.frozen() {
		t.Error("waiting for nobody")
	}
}

func TestARestartDuringARestart(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	e.wait(10 * time.Second)
	e.restart(time.Minute)
	e.back("robin")
	e.now = e.now.Add(5 * time.Second)
	e.restart(time.Minute)
	if s := e.View("robin", e.now); s.Frozen == nil || len(s.Frozen.Missing) != 3 || s.Clock.Left != 20_000 {
		t.Errorf("frozen %+v, clock %+v", s.Frozen, s.Clock)
	}
	e.back("robin", "asha", "mei")
	if c := e.View("robin", e.now).Clock; e.frozen() || c.Left != 20_000 {
		t.Errorf("frozen %v, clock %+v", e.frozen(), c)
	}
}

func TestACancelledHandGivesTheChipsBack(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha", "mei")
	e.foldOut()
	e.wait(5 * time.Second)
	before := []int{e.Session.Players["robin"].Chips, e.Session.Players["asha"].Chips, e.Session.Players["mei"].Chips}
	button := *e.Positions
	raiser := e.turn()
	e.act(poker.Raise, 500)
	e.ok(e.TopUp(raiser, e.now))
	leaver := e.turn()
	e.ok(e.Stand(leaver, e.now))
	e.Cancel(e.now)
	s := e.View("robin", e.now)
	if s.Hand != nil || s.Cancelled != 2 || s.Clock != nil || e.playing() {
		t.Errorf("hand %+v, cancelled %d", s.Hand, s.Cancelled)
	}
	for i, name := range []string{"robin", "asha", "mei"} {
		want := before[i]
		if name == raiser {
			want = 1000 // the chips they asked for
		}
		if got := e.Session.Players[name].Chips; got != want {
			t.Errorf("%s has %d, want %d", name, got, want)
		}
	}
	if e.seatOf(leaver) >= 0 || e.Session.Hands != 1 || *e.Positions != button {
		t.Errorf("seat %d, hands %d, positions %+v", e.seatOf(leaver), e.Session.Hands, e.Positions)
	}
	e.wait(5 * time.Second)
	if e.Number != 3 || !e.playing() || e.View("robin", e.now).Cancelled != 0 {
		t.Errorf("no new hand after it: number %d", e.Number)
	}
	e.Cancel(e.now)
	e.Cancel(e.now) // twice is no worse
}

func TestACopyThatMakesNoSense(t *testing.T) {
	e := dealt(t, Defaults(), "robin", "asha")
	good, err := e.Save(e.now)
	e.ok(err)
	if _, err := LoadTable(good, e.now); err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(good, &m); err != nil {
		t.Fatal(err)
	}
	change := func(f func(table map[string]any)) []byte {
		var c map[string]any
		_ = json.Unmarshal(good, &c)
		f(c["table"].(map[string]any))
		b, _ := json.Marshal(c)
		return b
	}
	m["v"] = 999
	later, _ := json.Marshal(m)
	for name, b := range map[string][]byte{
		"nothing":          nil,
		"half of it":       good[:len(good)/2],
		"another version":  later,
		"no session":       change(func(t map[string]any) { delete(t, "session") }),
		"a seat too few":   change(func(t map[string]any) { t["seats"] = t["seats"].([]any)[1:] }),
		"nobody to act":    change(func(t map[string]any) { t["seats"] = make([]any, 6) }),
		"unknown players":  change(func(t map[string]any) { t["dealt"] = nil }),
		"no poker hand":    change(func(t map[string]any) { t["hand"] = map[string]any{} }),
		"nobody has chips": change(func(t map[string]any) { t["session"].(map[string]any)["players"] = nil }),
	} {
		if _, err := LoadTable(b, e.now); err == nil {
			t.Errorf("%s: loaded", name)
		}
	}
}

func TestMarks(t *testing.T) {
	m := NewMarks("secret")
	p := Position{Table: uuid.NewString(), Hand: 42, Turn: 311}
	mark := m.Sign(p)
	if got, ok := m.Read(mark); !ok || got != p {
		t.Errorf("read %+v, %v", got, ok)
	}
	for name, bad := range map[string]string{
		"empty":       "",
		"no sign":     mark[:strings.LastIndex(mark, ".")],
		"a later one": strings.Replace(mark, ".42.", ".43.", 1),
		"foreign":     NewMarks("other").Sign(p),
		"rubbish":     "a.b.c.d.e",
		"long":        strings.Repeat("9", 10_000),
	} {
		if got, ok := m.Read(bad); ok {
			t.Errorf("%s: read as %+v", name, got)
		}
	}
	// A hand and a turn can't trade digits.
	if m.Sign(Position{"t", 1, 23}) == m.Sign(Position{"t", 12, 3}) {
		t.Error("two positions have one mark")
	}
	for _, c := range []struct {
		p    Position
		want bool
	}{{Position{"t", 2, 9}, false}, {Position{"t", 2, 10}, false}, {Position{"t", 2, 11}, true}, {Position{"t", 3, 1}, true}, {Position{"t", 1, 99}, false}} {
		if got := c.p.after(Position{"t", 2, 10}); got != c.want {
			t.Errorf("%+v is after: %v", c.p, got)
		}
	}
}

// testRedis is an empty corner of a real Redis, if there is one to test on.
func testRedis(t *testing.T) *redis.Client {
	t.Helper()
	url := os.Getenv("TEST_REDIS_URL")
	if url == "" {
		t.Skip("TEST_REDIS_URL is not set")
	}
	o, err := redis.ParseURL(url)
	if err != nil {
		t.Fatal(err)
	}
	c := redis.NewClient(o)
	t.Cleanup(func() { _ = c.Close() })
	return c
}

func TestTheRedisStore(t *testing.T) {
	c, ctx := testRedis(t), context.Background()
	s := NewRedisStore(c)
	s.(*redisStore).key = fmt.Sprintf("test:%s", t.Name())
	t.Cleanup(func() { c.Del(ctx, s.(*redisStore).key) })
	c.Del(ctx, s.(*redisStore).key)

	if b, err := s.Load(ctx, "a"); b != nil || err != nil {
		t.Errorf("a table that isn't there: %q, %v", b, err)
	}
	for _, id := range []string{"a", "b"} {
		if err := s.Save(ctx, id, []byte("table "+id)); err != nil {
			t.Fatal(err)
		}
	}
	if b, err := s.Load(ctx, "b"); string(b) != "table b" || err != nil {
		t.Errorf("loaded %q, %v", b, err)
	}
	if err := s.Delete(ctx, "a"); err != nil {
		t.Error(err)
	}
	if ids, err := s.Live(ctx); !slices.Equal(ids, []string{"b"}) || err != nil {
		t.Errorf("live: %v, %v", ids, err)
	}
	_ = c.Close()
	if _, err := s.Load(ctx, "b"); err == nil {
		t.Error("no Redis, and no error")
	}
}
