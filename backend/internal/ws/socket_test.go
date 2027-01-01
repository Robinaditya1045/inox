package ws_test

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/ws"
)

// tab is one browser tab connected to a room over a real WebSocket, so that what
// it sends goes through ReadPump as it does in production.
type tab struct {
	id     string
	conn   *websocket.Conn
	events chan []byte
}

// openTab connects userID to a room in a new tab and waits until the hub has
// synced them.
func openTab(t *testing.T, hub *ws.Hub, roomID, userID string) *tab {
	t.Helper()
	return connectTab(t, hub, roomID, userID, uuid.NewString())
}

// connectTab opens a socket from a given tab, which may already have one.
func connectTab(t *testing.T, hub *ws.Hub, roomID, userID, tabID string) *tab {
	t.Helper()
	opened := dialTab(t, &ws.Client{
		Hub: hub, RoomID: roomID, UserID: userID, Username: userID,
		Role: domain.RoleMember, JoinedAt: time.Now(), CanLead: true, Tab: tabID,
	})
	awaitEvent(t, opened.events, ws.EventSyncPlayback, 2*time.Second)
	return opened
}

// dialTab connects a client over a real WebSocket.
func dialTab(t *testing.T, client *ws.Client) *tab {
	t.Helper()
	upgrader := websocket.Upgrader{}
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		conn, err := upgrader.Upgrade(w, r, nil)
		if err != nil {
			return
		}
		client.Conn, client.Send = conn, make(chan []byte, 256)
		client.Hub.Register <- client
		go client.WritePump()
		go client.ReadPump()
	}))
	t.Cleanup(server.Close)

	conn, _, err := websocket.DefaultDialer.Dial("ws"+strings.TrimPrefix(server.URL, "http"), nil)
	if err != nil {
		t.Fatalf("%s: dial: %v", client.UserID, err)
	}
	t.Cleanup(func() { _ = conn.Close() })

	opened := &tab{id: client.Tab, conn: conn, events: make(chan []byte, 256)}
	go func() {
		for {
			_, data, err := conn.ReadMessage()
			if err != nil {
				return
			}
			opened.events <- data
		}
	}()
	return opened
}

func (b *tab) send(t *testing.T, typ ws.EventType, targetID string, payload any) {
	t.Helper()
	msg := map[string]any{"type": typ, "payload": payload}
	if targetID != "" {
		msg["target_id"] = targetID
	}
	if err := b.conn.WriteJSON(msg); err != nil {
		t.Fatalf("send %s: %v", typ, err)
	}
}
