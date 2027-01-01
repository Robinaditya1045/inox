package ws_test

import (
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/ws"
)

// A game room has chat, presence and voice like any other, and no film.
func TestAGameRoomHasNoFilm(t *testing.T) {
	hub := ws.NewHub()
	hub.SetRoomService(ownedRoom)
	go hub.Run()
	defer hub.Shutdown()

	open := func(userID string) *tab {
		return dialTab(t, &ws.Client{
			Hub: hub, RoomID: "table", Kind: domain.RoomKindGame, UserID: userID, Username: userID,
			Role: domain.RoleMember, JoinedAt: time.Now(), CanLead: true, Tab: uuid.NewString(),
		})
	}
	owner := open("owner")
	awaitPresence(t, owner.events, "owner")
	viewer := open("viewer")
	awaitPresence(t, owner.events, "owner", "viewer")

	owner.send(t, ws.EventPlay, "", ws.VideoControlPayload{MediaTimeSeconds: 12})
	owner.send(t, ws.EventChangeMedia, "", ws.VideoControlPayload{MediaURL: "https://cdn.test/other.mp4"})
	owner.send(t, ws.EventQueueSet, "", ws.QueueSetPayload{Queue: threeFilms})
	owner.send(t, ws.EventLivePosition, "", map[string]any{"fragment_sn": 5})
	owner.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "deal"})
	for _, who := range []*tab{owner, viewer} {
		for {
			evt := readEventWithin(t, who.events, 2*time.Second)
			if evt.Type == ws.EventChatMessage {
				break
			}
			if evt.Type == ws.EventSyncPlayback || evt.Type == ws.EventPlay || evt.Type == ws.EventChangeMedia || evt.Type == ws.EventQueueState {
				t.Errorf("a game room was sent %s %s", evt.Type, evt.Payload)
			}
		}
	}
	if a := activityNow(t, hub)["table"]; a.viewers != 2 || a.playing || a.url != "" {
		t.Errorf("activity is %+v", a)
	}
}
