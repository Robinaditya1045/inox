package game

import (
	"context"
	"strings"
	"sync"
	"testing"
	"testing/synctest"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/ws"
	"github.com/redis/go-redis/v9"
)

// looks counts how often each room was looked at.
type looks struct {
	mu   sync.Mutex
	many map[string]int
}

func (l *looks) look(room string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.many[room]++
}

func (l *looks) at(room string) int {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.many[room]
}

// soon waits up to two seconds for something to be true.
func soon(t *testing.T, what string, is func() bool) {
	t.Helper()
	for end := time.Now().Add(2 * time.Second); !is(); time.Sleep(5 * time.Millisecond) {
		if time.Now().After(end) {
			t.Fatalf("waited two seconds for %s", what)
		}
	}
}

// The events are the main backend's own, sent the way it sends them.
func TestKicksRoleChangesAndDeletionsAreHeard(t *testing.T) {
	client := testRedis(t)
	bus := ws.NewRedisEventBus(client)
	seen := &looks{many: map[string]int{}}
	notices := NewNotices(client, seen.look)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go notices.Listen(ctx)

	here, other := uuid.NewString(), uuid.NewString()
	stop := notices.Watch(here)
	soon(t, "the first look", func() bool { return seen.at(here) == 1 }) // whatever happened before it listened

	say := func(room string, kind ws.EventType) {
		t.Helper()
		if err := bus.Publish(ctx, &ws.Event{Type: kind, RoomID: room}); err != nil {
			t.Fatal(err)
		}
	}
	for i, kind := range []ws.EventType{ws.EventRoomClosed, ws.EventRemovedFromRoom, ws.EventPermissionsChanged} {
		say(here, kind)
		soon(t, string(kind), func() bool { return seen.at(here) == i+2 })
	}

	// Chat and the like are none of its business, and neither are rooms without a table.
	say(here, ws.EventChatMessage)
	say(other, ws.EventRoomClosed)
	say(here, ws.EventRoomClosed)
	soon(t, "the next notice", func() bool { return seen.at(here) == 5 })
	if got := seen.at(other); got != 0 {
		t.Errorf("looked at a room nobody watches %d times", got)
	}

	stop()
	soon(t, "it to stop listening", func() bool {
		n, err := client.Publish(ctx, roomChannel(here), `{"type":"ROOM_CLOSED"}`).Result()
		return err == nil && n == 0
	})
}

// While the connection to Redis is gone nobody tells it anything, so it looks again at
// every table once it is back.
func TestWhatWasMissedIsLookedUp(t *testing.T) {
	// Named, so that only this test's own connection is cut.
	opts := *testRedis(t).Options()
	opts.ClientName = "test-" + uuid.NewString()
	client := redis.NewClient(&opts)
	t.Cleanup(func() { _ = client.Close() })
	seen := &looks{many: map[string]int{}}
	notices := NewNotices(client, seen.look)
	ctx, cancel := context.WithCancel(t.Context())
	defer cancel()
	go notices.Listen(ctx)
	rooms := []string{uuid.NewString(), uuid.NewString()}
	for _, room := range rooms {
		defer notices.Watch(room)()
		soon(t, "the first look", func() bool { return seen.at(room) >= 1 })
	}
	before := []int{seen.at(rooms[0]), seen.at(rooms[1])}
	conns, err := client.Do(ctx, "CLIENT", "LIST", "TYPE", "pubsub").Text()
	if err != nil {
		t.Fatal(err)
	}
	cut := 0
	for _, conn := range strings.Split(conns, "\n") {
		if strings.Contains(conn, opts.ClientName) {
			id, _, _ := strings.Cut(strings.TrimPrefix(conn, "id="), " ")
			if err := client.ClientKillByFilter(ctx, "ID", id).Err(); err != nil {
				t.Fatal(err)
			}
			cut++
		}
	}
	if cut != 1 {
		t.Fatalf("cut %d connections, want 1", cut)
	}
	for i, room := range rooms {
		soon(t, "another look", func() bool { return seen.at(room) > before[i] })
	}
}

// A browser can't send these: the main backend only passes on what it lists. Should one
// turn up all the same, it does nothing, because what is true is read from Postgres.
func TestANoticeThatIsNotTrueDoesNothing(t *testing.T) {
	inHouse(t, func(t *testing.T, h *house) {
		at := h.dealt("ana", "ben")
		h.LookAgain("room")
		synctest.Wait()
		for name, p := range at {
			if s := p.state(); s.Seats[0] == nil || s.Seats[1] == nil || s.Hand.Number != 1 {
				t.Errorf("%s sees %+v", name, s.Seats)
			}
		}
		h.members.set("ben", domain.RoleModerator)
		h.LookAgain("room")
		synctest.Wait()
		if s := at["ben"].state(); s.Me.Role != domain.RoleModerator || !s.Me.Host {
			t.Errorf("ben's new role didn't arrive: %+v", s.Me)
		}
	})
}
