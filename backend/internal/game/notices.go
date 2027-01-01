package game

import (
	"context"
	"encoding/json"
	"strings"

	"github.com/redis/go-redis/v9"
)

// The main backend announces what happens in a room on this Redis channel.
const roomChannelPrefix = "inox:room:events:"

func roomChannel(room string) string { return roomChannelPrefix + room }

// Notices hears from the main backend when the members of a room with a table change. It
// only passes on that something did.
type Notices struct {
	sub  *redis.PubSub
	look func(room string)
}

// NewNotices calls look with a room whenever it should be looked at again.
func NewNotices(client *redis.Client, look func(room string)) *Notices {
	return &Notices{sub: client.Subscribe(context.Background()), look: look}
}

// Watch listens for one room until the function it returns is called.
func (n *Notices) Watch(room string) (stop func()) {
	// Without Redis both fail, and are made up for when it is back.
	_ = n.sub.Subscribe(context.Background(), roomChannel(room))
	return func() { _ = n.sub.Unsubscribe(context.Background(), roomChannel(room)) }
}

// Listen passes notices on until ctx ends.
func (n *Notices) Listen(ctx context.Context) {
	defer n.sub.Close()
	heard := n.sub.ChannelWithSubscriptions()
	for {
		select {
		case <-ctx.Done():
			return
		case m, ok := <-heard:
			if !ok {
				return
			}
			if room, changed := readNotice(m); changed {
				// A table that is busy must not keep the others waiting.
				go n.look(room)
			}
		}
	}
}

func readNotice(m any) (room string, changed bool) {
	switch m := m.(type) {
	case *redis.Subscription:
		// Also after every reconnection, when something may have been missed.
		return strings.TrimPrefix(m.Channel, roomChannelPrefix), m.Kind == "subscribe"
	case *redis.Message:
		var event struct {
			Type string `json:"type"`
		}
		if json.Unmarshal([]byte(m.Payload), &event) != nil {
			return "", false
		}
		switch event.Type {
		case "ROOM_CLOSED", "REMOVED_FROM_ROOM", "PERMISSIONS_CHANGED":
			return strings.TrimPrefix(m.Channel, roomChannelPrefix), true
		}
	}
	return "", false
}
