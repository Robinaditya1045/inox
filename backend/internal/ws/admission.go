package ws

// What a member may say. Everything a browser sends passes through here, on its
// own connection's goroutine, before it reaches the hub loop: a permission check
// reads the database, and the loop serves every room.

import (
	"context"
	"log/slog"
	"time"
)

// permissionCheckTimeout bounds the database read behind a playback command. A
// check that cannot finish refuses the command.
const permissionCheckTimeout = 2 * time.Second

// memberMaySend reports whether an event type is one members send at all. The
// rest are the hub's own -- ROOM_CLOSED, SYNC_PLAYBACK, LIVE_LEADER -- and it
// acts on them as well as relaying them, so a member who could send one could
// empty the room or take over what it plays.
func memberMaySend(t EventType) bool {
	switch t {
	case EventChatMessage,
		EventWebRTCOffer, EventWebRTCAnswer, EventWebRTCICECand,
		// Checked against the room's leader in applyLivePosition.
		EventLivePosition,
		EventVoiceInvite, EventVoiceInviteReply:
		return true
	}
	return isSFUSignal(t) || isPlaybackControl(t)
}

// isPlaybackControl reports whether an event changes what the room is playing,
// which takes the can_control_playback permission.
func isPlaybackControl(t EventType) bool {
	switch t {
	case EventPlay, EventPause, EventSeek, EventSetRate, EventChangeMedia:
		return true
	}
	return isQueueCommand(t)
}

// admitFromMember decides whether an event a member's browser sent goes any
// further. Safe to call from any goroutine.
//
// A refused playback command does go on, marked as such, and the hub answers it
// with where the room really is: the sender's player has already acted on it, and
// would otherwise drift off on its own while still claiming to be in sync.
func (h *Hub) admitFromMember(event *Event) bool {
	if !memberMaySend(event.Type) {
		slog.Warn("dropping websocket event members may not send", "type", event.Type, "user_id", event.SenderID, "room_id", event.RoomID)
		return false
	}
	if !isPlaybackControl(event.Type) || h.roomService == nil {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), permissionCheckTimeout)
	defer cancel()
	if err := h.roomService.CheckPlaybackPermission(ctx, event.RoomID, event.SenderID); err != nil {
		slog.Warn("refusing playback command", "type", event.Type, "user_id", event.SenderID, "room_id", event.RoomID, "error", err)
		event.refused = true
	}
	return true
}
