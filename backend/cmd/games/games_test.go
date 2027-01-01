package main

import (
	"context"
	"fmt"
	"math/rand/v2"
	"os"
	"os/exec"
	"reflect"
	"slices"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/game"
	"github.com/inox/inox/backend/internal/game/poker"
)

var quick = map[string]any{"pause": 3, "act": 15, "bank": 0}

// wild is a player who does anything they are allowed to.
func wild(s game.State) *poker.Action {
	o := s.Me.Options
	can := []poker.Action{}
	if o.Check {
		can = append(can, poker.Action{Kind: poker.Check}, poker.Action{Kind: poker.Check})
	}
	if o.Call > 0 {
		can = append(can, poker.Action{Kind: poker.Call}, poker.Action{Kind: poker.Call}, poker.Action{Kind: poker.Fold})
	}
	if o.Min > 0 {
		can = append(can, poker.Action{Kind: poker.Raise, To: o.Min}, poker.Action{Kind: poker.AllIn})
	}
	return &can[rand.IntN(len(can))]
}

func TestAnEvening(t *testing.T) {
	t.Parallel()
	x := startInox(t, 10)
	ana, ben, cleo, dev := x.person("ana"), x.person("ben"), x.person("cleo"), x.person("dev")
	table := x.table(quick, ana, ben, cleo)
	dev.must(x.server, "POST", "/api/v1/rooms/"+table+"/join", nil, nil)
	if err := dev.open(table); err != nil { // who only watches
		t.Fatal(err)
	}
	all := []*person{ana, ben, cleo, dev}
	for _, p := range all[:3] {
		p.plays(wild)
	}
	ana.do("GAME_HOST", map[string]any{"do": "start"})
	given := func(s game.State) (n int) {
		for _, p := range s.Session.Players {
			n += p.Taken
		}
		return n
	}
	for hand := 1; hand <= 3; hand++ {
		s := dev.waits(fmt.Sprintf("the end of hand %d", hand), 30*time.Second, func(s game.State) bool {
			return s.Hand != nil && s.Hand.Number >= hand && s.Hand.Actor < 0 && len(s.Hand.Pots) > 0 && s.NextHand != nil || s.Waiting != ""
		})
		if chips(s) != given(s) {
			t.Errorf("after hand %d there are %d chips, and %d were given", s.Hand.Number, chips(s), given(s))
		}
		if s.Waiting != "" {
			break // somebody has won everything
		}
	}
	for _, p := range all[:3] {
		p.plays(calm) // so that the last hand ends soon
	}
	ana.do("GAME_HOST", map[string]any{"do": "end"})
	s := dev.waits("the end", 30*time.Second, func(s game.State) bool { return s.Session == nil && s.Last != nil })
	x.fine(all...)

	// It is all in the record, for those who may see it.
	var hands []game.PastHand
	until(t, 5*time.Second, "the last hand to be written", func() bool {
		dev.must(x.games, "GET", "/api/v1/games/tables/"+table+"/hands", nil, &hands)
		return len(hands) == s.Last.Hands
	})
	for _, h := range hands {
		sum := 0
		for _, p := range h.Players {
			sum += p.After - p.Before
			if p.Cards != nil && !p.Shown {
				t.Errorf("dev, who watched, can look up %s's cards in hand %d", p.Name, h.Number)
			}
		}
		if sum != 0 {
			t.Errorf("hand %d made or lost %d chips", h.Number, sum)
		}
	}
	var sessions []game.PastSession
	until(t, 5*time.Second, "the session to be written", func() bool {
		ben.must(x.games, "GET", "/api/v1/games/sessions", nil, &sessions)
		return len(sessions) == 1
	})
	if sessions[0].Hands != s.Last.Hands || len(sessions[0].Players) != 3 {
		t.Errorf("the record says %+v, the table said %+v", sessions[0], s.Last)
	}
}

// Killed without warning in the middle of a hand, the program comes back to the same
// decision of the same hand with the same cards.
func TestKilledMidHand(t *testing.T) {
	t.Parallel()
	x := startInox(t, 11)
	ana, ben, cleo := x.person("ana"), x.person("ben"), x.person("cleo")
	all := []*person{ana, ben, cleo}
	table := x.table(quick, all...)
	ana.do("GAME_HOST", map[string]any{"do": "start"})
	for i := range 2 { // two of them call, and the third has to think
		for _, p := range all {
			p.waits("the hand", 5*time.Second, func(s game.State) bool { return s.Hand != nil && s.Hand.Turn > i })
		}
		for _, p := range all {
			if s := p.state(); s.Me.Options != nil && i == 0 {
				a := calm(s)
				p.do("GAME_ACTION", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn, "action": a.Kind, "to": a.To})
			}
		}
	}
	before := map[*person]game.State{}
	for _, p := range all {
		before[p] = p.state()
	}

	x.games.stop(syscall.SIGKILL)
	for _, p := range all {
		until(t, 5*time.Second, p.name+"'s socket to break", func() bool { return p.closed() != 0 })
	}
	down := time.Now()
	x.games.start()
	x.games.ready()
	t.Logf("back after %v", time.Since(down))
	for _, p := range all {
		was := before[p]
		p.mu.Lock()
		p.last = was // what their page still shows, and so which mark it gives back
		p.mu.Unlock()
		if err := p.open(table); err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range all {
		was := before[p]
		s := p.waits("the hand again", 5*time.Second, func(s game.State) bool { return s.Hand != nil && s.Frozen == nil && s.Clock != nil })
		if s.Hand.Number != was.Hand.Number || s.Hand.Turn != was.Hand.Turn || s.Hand.Actor != was.Hand.Actor ||
			!reflect.DeepEqual(s.Hand.Cards, was.Hand.Cards) || !reflect.DeepEqual(s.Hand.Players, was.Hand.Players) {
			t.Errorf("%s had\n%+v and is shown\n%+v", p.name, was.Hand, s.Hand)
		}
	}
	for _, p := range all {
		p.plays(calm)
	}
	ana.waits("the next hand", 30*time.Second, func(s game.State) bool { return s.Hand != nil && s.Hand.Number == 2 })
	x.fine(all...)
}

// Neither the main backend nor the chat is needed to play on.
func TestTheRestOfInoxStops(t *testing.T) {
	t.Parallel()
	x := startInox(t, 12)
	ana, ben := x.person("ana"), x.person("ben")
	table := x.table(quick, ana, ben)
	ana.do("GAME_HOST", map[string]any{"do": "start"})
	ana.waits("a hand", 5*time.Second, func(s game.State) bool { return s.Hand != nil })

	// Nobody can write a chat message, as when the database is busy with something big.
	chat, res, err := websocket.DefaultDialer.Dial(fmt.Sprintf("ws://%s/api/v1/rooms/%s/ws?session_id=%s", x.server.addr, table, ana.session), nil)
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	defer chat.Close()
	tx, err := x.db.Begin(t.Context())
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(context.Background())
	if _, err := tx.Exec(t.Context(), `LOCK TABLE chat_messages IN ACCESS EXCLUSIVE MODE`); err != nil {
		t.Fatal(err)
	}
	for range 20 {
		if err := chat.WriteJSON(map[string]any{"type": "CHAT_MESSAGE", "payload": map[string]any{"message": "hello?"}}); err != nil {
			t.Fatal(err)
		}
	}
	until(t, 5*time.Second, "a chat message to wait for the lock", func() bool {
		var waiting int
		if err := x.db.QueryRow(t.Context(), `SELECT COUNT(*) FROM pg_locks WHERE NOT granted AND relation = 'chat_messages'::regclass`).Scan(&waiting); err != nil {
			t.Fatal(err)
		}
		return waiting > 0
	})
	ana.plays(calm)
	ben.plays(calm)
	from := time.Now()
	ben.waits("the end of a hand without chat", 5*time.Second, func(s game.State) bool { return s.Hand.Actor < 0 && len(s.Hand.Pots) > 0 })
	t.Logf("a hand with the chat stuck took %v", time.Since(from))
	if err := tx.Rollback(t.Context()); err != nil {
		t.Fatal(err)
	}

	x.server.stop(syscall.SIGKILL)
	ben.waits("a hand without the main backend", 20*time.Second, func(s game.State) bool {
		return s.Hand.Number == 2 && s.Hand.Actor < 0 && len(s.Hand.Pots) > 0
	})
	x.fine(ana, ben)
}

// A Redis that is there but doesn't answer holds up one move, for a quarter of a second,
// and no other. Once it answers again it is told what it missed.
func TestRedisStopsAnswering(t *testing.T) {
	t.Parallel()
	x := startInox(t, 15)
	v := x.valve()
	x.games.stop(syscall.SIGTERM)
	x.games.env = []string{"REDIS_URL=" + v.url}
	x.games.start()
	x.games.ready()
	ana, ben := x.person("ana"), x.person("ben")
	slow := map[string]any{"small": 5, "start": 1000, "act": 30, "bank": 0, "seats": 2, "pause": 10}
	table := x.table(slow, ana, ben)
	ana.do("GAME_HOST", map[string]any{"do": "start"})
	for _, p := range []*person{ana, ben} {
		p.waits("a hand", 5*time.Second, func(s game.State) bool { return s.Hand != nil && s.Hand.Turn > 0 })
	}

	v.turn(false)
	var at int
	for i, most := range []time.Duration{time.Second, 100 * time.Millisecond, 100 * time.Millisecond} {
		mover, other := ana, ben
		if ben.state().Me.Options != nil {
			mover, other = ben, ana
		}
		s := mover.state()
		a := calm(s)
		from := time.Now()
		mover.do("GAME_ACTION", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn, "action": a.Kind, "to": a.To})
		at = other.waits("the move", 10*time.Second, func(now game.State) bool { return now.Hand.Turn > s.Hand.Turn }).Hand.Turn
		if took := time.Since(from); took > most {
			t.Errorf("move %d took %v with Redis silent, want less than %v", i+1, took, most)
		} else {
			t.Logf("move %d took %v", i+1, took)
		}
		for _, p := range []*person{ana, ben} { // the next card may have to come first
			p.waits("who is next", 5*time.Second, func(now game.State) bool { return now.Hand.Turn >= at && now.Hand.Actor >= 0 })
		}
		until(t, 5*time.Second, "somebody's turn", func() bool {
			return ana.state().Me.Options != nil || ben.state().Me.Options != nil
		})
	}

	v.turn(true)
	until(t, 10*time.Second, "the copy to catch up", func() bool {
		b, err := x.redis.HGet(t.Context(), "inox:game:tables", table).Bytes()
		if err != nil {
			t.Fatal(err)
		}
		saved, err := game.LoadTable(b, time.Now())
		return err == nil && saved.Turn >= at
	})
	x.fine(ana, ben)
}

// Kicks, roles and deletions happen in the main backend, which tells nobody but Redis.
func TestWhatHostsDoInTheRoom(t *testing.T) {
	t.Parallel()
	x := startInox(t, 13)
	ana, ben, cleo := x.person("ana"), x.person("ben"), x.person("cleo")
	table := x.table(quick, ana, ben, cleo)
	room := "/api/v1/rooms/" + table
	ana.must(x.server, "PUT", room+"/members/"+ben.id+"/role", map[string]any{"role": "moderator"}, nil)
	ben.waits("that they are a host", 3*time.Second, func(s game.State) bool { return s.Me.Host })

	ana.do("GAME_HOST", map[string]any{"do": "start"})
	cleo.waits("a hand", 5*time.Second, func(s game.State) bool { return s.Hand != nil })
	ana.must(x.server, "DELETE", room+"/members/"+cleo.id, nil, nil)
	until(t, 3*time.Second, "cleo to be sent away", func() bool { return cleo.closed() == game.CloseRemoved })
	ana.waits("cleo's hand folded", 3*time.Second, func(s game.State) bool {
		i := slices.IndexFunc(s.Hand.Players, func(p game.HandPlayer) bool { return p.ID == cleo.id })
		return s.Hand.Players[i].Folded && s.Hand.Actor >= 0
	})
	if err := cleo.open(table); err != nil {
		t.Fatal(err)
	}
	until(t, 3*time.Second, "cleo to be refused", func() bool { return cleo.closed() == game.CloseRemoved })

	ana.plays(calm)
	ben.plays(calm)
	ana.waits("the hand to end", 10*time.Second, func(s game.State) bool { return s.Hand.Actor < 0 && s.NextHand != nil })
	ana.must(x.server, "DELETE", room, nil, nil)
	for _, p := range []*person{ana, ben} {
		until(t, 3*time.Second, p.name+" to be told", func() bool { return p.closed() == game.CloseRoomGone })
	}
	var mine []game.PastSession
	until(t, 5*time.Second, "the record to be written", func() bool {
		cleo.must(x.games, "GET", "/api/v1/games/sessions", nil, &mine)
		return len(mine) == 1
	})
	if mine[0].Room != "" || mine[0].Hands != 1 || len(mine[0].Players) != 3 {
		t.Errorf("the record is %+v", mine[0])
	}
	x.fine(ana, ben, cleo)
}

// Twenty full tables play much faster than people do, on one core shared with a film being
// encoded, which is what the server has. It takes half a minute of a whole core, so it
// only runs when asked to: GAMES_TEST_LOAD=1.
func TestTwentyTables(t *testing.T) {
	if os.Getenv("GAMES_TEST_LOAD") == "" {
		t.Skip("GAMES_TEST_LOAD is not set")
	}
	const tables, seats, core = 20, 6, "3"
	x := startInox(t, 14)
	if _, err := exec.LookPath("taskset"); err == nil {
		x.games.stop(syscall.SIGTERM)
		x.games.wrap = []string{"taskset", "-c", core}
		x.games.start()
		x.games.ready()
	}

	var mu sync.Mutex
	asked := map[string]time.Time{}     // by table, hand and turn
	times := map[string]time.Duration{} // until the last of them had seen the move
	key := func(s game.State, turn int) string { return fmt.Sprint(s.ID, s.Hand.Number, turn) }
	heard := func(p *person, s game.State) {
		if s.Hand == nil {
			return
		}
		mu.Lock()
		defer mu.Unlock()
		k := key(s, s.Hand.Turn-1)
		if at, ok := asked[k]; ok {
			times[k] = max(times[k], time.Since(at))
		}
	}
	all := make([][]*person, tables)
	for i := range all {
		for j := range seats {
			p := x.person(fmt.Sprintf("p%dx%d", i, j))
			p.heard = heard
			all[i] = append(all[i], p)
		}
	}
	var wg sync.WaitGroup
	for _, people := range all {
		wg.Add(1)
		go func() {
			defer wg.Done()
			x.table(map[string]any{"pause": 3, "start": 5000}, people...)
		}()
	}
	wg.Wait()
	if t.Failed() {
		return
	}

	stop := make(chan struct{})
	for _, people := range all {
		wg.Add(1)
		go func() {
			defer wg.Done()
			people[0].do("GAME_HOST", map[string]any{"do": "start"})
			for {
				select {
				case <-stop:
					return
				case <-time.After(time.Duration(50+rand.IntN(150)) * time.Millisecond): // thinking
				}
				for _, p := range people {
					p.mu.Lock()
					if s := p.last; s.Me.Options != nil {
						a := wild(s)
						if a.Kind == poker.AllIn {
							a = calm(s) // or the tables would soon be empty
						}
						mu.Lock()
						asked[key(s, s.Hand.Turn)] = time.Now()
						mu.Unlock()
						p.say("GAME_ACTION", map[string]any{"hand": s.Hand.Number, "turn": s.Hand.Turn, "action": a.Kind, "to": a.To})
						p.last.Me.Options = nil
					}
					p.mu.Unlock()
				}
			}
		}()
	}
	measure := func(what string, d time.Duration) []time.Duration {
		mu.Lock()
		clear(asked)
		clear(times)
		mu.Unlock()
		time.Sleep(d)
		mu.Lock()
		defer mu.Unlock()
		var took []time.Duration
		for _, one := range times {
			took = append(took, one)
		}
		slices.Sort(took)
		if len(took) < 500 {
			t.Fatalf("%s: only %d moves of %d", what, len(took), len(asked))
		}
		at := func(share float64) time.Duration {
			return took[int(share*float64(len(took)-1))].Round(10 * time.Microsecond)
		}
		t.Logf("%s: %d moves, until the last of six had seen each: half in %v, 99 of 100 in %v, all in %v", what, len(took), at(.5), at(.99), at(1))
		return took
	}
	measure("quiet", 12*time.Second)
	encode := exec.Command("taskset", "-c", core, "ffmpeg", "-loglevel", "error", "-f", "lavfi", "-i", "testsrc2=s=1920x1080:r=30",
		"-t", "3600", "-c:v", "libx264", "-preset", "veryfast", "-f", "null", "-")
	if err := encode.Start(); err != nil {
		t.Skipf("no encode to run beside it: %v", err)
	}
	took := measure("with a film being encoded on the same core", 15*time.Second)
	_ = encode.Process.Kill()
	_ = encode.Wait()
	close(stop)
	wg.Wait()
	if at := took[len(took)*99/100]; at > 10*time.Millisecond {
		t.Errorf("99 of 100 moves took up to %v, want 10ms", at)
	}
	for _, people := range all {
		for _, p := range people {
			p.mu.Lock()
			p.failed = slices.DeleteFunc(p.failed, func(f string) bool { return strings.Contains(f, `"late"`) })
			p.mu.Unlock()
		}
		x.fine(people...)
	}
}
