package handler

import (
	"log/slog"
	"net/http"
	"time"

	"github.com/gorilla/websocket"
	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/api/respond"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/ws"
)

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	// CheckOrigin prevents Cross-Site WebSocket Hijacking (CSWSH).
	CheckOrigin: func(r *http.Request) bool {
		origin := r.Header.Get("Origin")
		if origin == "" {
			return true
		}
		return middleware.IsOriginAllowed(origin)
	},
}

// WSHandler manages HTTP protocol upgrade requests for real-time room sessions.
type WSHandler struct {
	hub *ws.Hub
}

// maxTabIDLength is far more than the viewer's own IDs need.
const maxTabIDLength = 64

// NewWSHandler constructs a new WebSocket upgrade controller.
func NewWSHandler(hub *ws.Hub) *WSHandler {
	return &WSHandler{hub: hub}
}

// ServeWS intercepts GET requests to /api/v1/rooms/{id}/ws, verifies authentication and room membership
// via context, and upgrades the connection to a bi-directional WebSocket socket.
func (h *WSHandler) ServeWS(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized websocket upgrade attempt")
		return
	}

	roomID := r.PathValue("id")
	if roomID == "" {
		respond.WriteError(w, http.StatusBadRequest, "missing room id parameter")
		return
	}

	// Upgrade HTTP handshake to WebSocket TCP connection
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		slog.Error("websocket protocol upgrade failed", "room_id", roomID, "user_id", session.UserID, "error", err)
		return
	}

	// RequireRoomMembership already resolved this user's role for the route guard;
	// reusing it here keeps role lookups out of the hub's single-threaded event loop.
	role := domain.RoleGuest
	if member, ok := middleware.GetRoomMemberFromContext(r.Context()); ok {
		role = member.Role
	}

	kind := domain.RoomKindWatch
	if rm, ok := middleware.GetRoomFromContext(r.Context()); ok {
		kind = rm.Kind
	}

	// Chosen by the viewer, once per page load. It only ever tells one person's tabs
	// apart, so nothing rides on what they put there.
	tab := r.URL.Query().Get("tab")
	if len(tab) > maxTabIDLength {
		tab = ""
	}

	client := &ws.Client{
		Hub:      h.hub,
		Conn:     conn,
		Send:     make(chan []byte, 256),
		RoomID:   roomID,
		Kind:     kind,
		UserID:   session.UserID,
		Username: session.Username,
		Role:     role,
		JoinedAt: time.Now(),
		CanLead:  true,
		Tab:      tab,
	}

	// Register client connection with central Hub dispatcher
	h.hub.Register <- client

	// Start independent concurrent pumps for reading and writing frames
	go client.WritePump()
	go client.ReadPump()
}
