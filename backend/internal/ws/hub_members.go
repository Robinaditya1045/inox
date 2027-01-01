package ws

// Changes to who is in a room and what they may do there, made over HTTP:
// disconnecting people when the room is deleted or when a member is kicked or
// leaves, and applying new permissions.

import (
	"encoding/json"
	"log/slog"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/observability"
)

type memberRemoval struct {
	roomID string
	userID string
	reason RemovalReason
}

// CloseRoom disconnects everyone in a room that has just been deleted, after
// telling them why. Safe to call from any goroutine. The notice goes out as a
// server event, so with the Redis event bus every process closes its share.
func (h *Hub) CloseRoom(roomID string) {
	select {
	case h.closeRequests <- roomID:
	default:
		// Their sockets stay up, but every event they send is refused once the
		// room is gone, and the next reconnect fails.
		slog.Warn("dropped room close request; hub queue full", "room_id", roomID)
	}
}

// closeRoomLocal must only run on the hub loop.
func (h *Hub) closeRoomLocal(event *Event) {
	roomClients := h.rooms[event.RoomID]
	connections := len(roomClients)
	data, err := json.Marshal(event)
	if err != nil {
		slog.Error("failed to serialize room close notice", "error", err)
		return
	}
	for client := range roomClients {
		// Queued ahead of the close, so writePump sends the notice and then the
		// close frame. A full buffer just means they get the close frame alone.
		select {
		case client.Send <- data:
		default:
		}
		close(client.Send)
		delete(roomClients, client)
		observability.Global().DecActiveWSConnections()
	}
	slog.Info("closed deleted room", "room_id", event.RoomID, "connections", connections)
	h.retireRoom(event.RoomID)
}

// RemoveMember disconnects someone from a room they are no longer a member of,
// after telling them why. Safe to call from any goroutine. Without it a kicked
// member's socket stays open: everything they send is refused, but they still
// count as present and still receive the room's events.
func (h *Hub) RemoveMember(roomID, userID string, reason RemovalReason) {
	select {
	case h.removeRequests <- memberRemoval{roomID: roomID, userID: userID, reason: reason}:
	default:
		slog.Warn("dropped member removal; hub queue full", "room_id", roomID, "user_id", userID)
	}
}

// removalEvent is a server event, so with the Redis event bus it reaches every
// process the member is connected to.
func removalEvent(removal memberRemoval) *Event {
	payload, _ := json.Marshal(RemovedFromRoomPayload{Reason: removal.reason})
	return &Event{
		Type:      EventRemovedFromRoom,
		RoomID:    removal.roomID,
		TargetID:  removal.userID,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	}
}

// removeMemberLocal closes every connection the removed member has to the room
// on this process. Must only run on the hub loop.
func (h *Hub) removeMemberLocal(event *Event) {
	data, err := json.Marshal(event)
	if err != nil {
		slog.Error("failed to serialize member removal notice", "error", err)
		return
	}
	for client := range h.rooms[event.RoomID] {
		if client.UserID != event.TargetID {
			continue
		}
		// Queued ahead of the close, as in closeRoomLocal. unregisterClient then
		// does what a disconnect does: hangs up their voice, hands on live
		// leadership and tells the room who is left.
		select {
		case client.Send <- data:
		default:
		}
		h.unregisterClient(client)
	}
}

// PermissionsChanged applies a member's new role to what they are doing in the
// room right now, and tells their browser. Safe to call from any goroutine.
// Without it someone just stopped from speaking talks on until they rejoin: the
// rest of what they send is checked as they send it, but a call is not.
func (h *Hub) PermissionsChanged(roomID, userID string, role domain.Role, permissions domain.Permissions) {
	payload, err := json.Marshal(PermissionsChangedPayload{Role: role, Permissions: permissions})
	if err != nil {
		slog.Error("failed to marshal permissions change", "error", err)
		return
	}
	// A server event, so with the Redis event bus it reaches the process the
	// member's call is on.
	event := &Event{
		Type:      EventPermissionsChanged,
		RoomID:    roomID,
		TargetID:  userID,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	}
	select {
	case h.permissionChanges <- event:
	default:
		slog.Warn("dropped permissions change; hub queue full", "room_id", roomID, "user_id", userID)
	}
}
