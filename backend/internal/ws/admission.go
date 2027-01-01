package ws

// What a member may say. Everything a browser sends passes through here, on its
// own connection's goroutine, before it reaches the hub loop: a permission check
// reads the database, and the loop serves every room.

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/sfu"
)

// permissionCheckTimeout bounds the database read behind a permission check. One
// that cannot finish refuses the event.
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

// needsPermission reports whether an event is one a member's permissions decide.
func needsPermission(t EventType) bool {
	return isPlaybackControl(t) || t == EventChatMessage || t == EventSFUOffer
}

// permits reports whether someone with these permissions may send an event.
func permits(p domain.Permissions, t EventType) bool {
	switch {
	case isPlaybackControl(t):
		return p.CanControlPlayback
	case t == EventChatMessage:
		return p.CanSendMessages
	case t == EventSFUOffer:
		// Being in voice means having a microphone there. Cameras and screens are
		// checked as they are published, which is when it is known which is which
		// (see publishableKinds).
		return p.CanStreamAudio
	}
	return true
}

// publishableKinds is the media someone with these permissions may send into a
// call.
func publishableKinds(p domain.Permissions) map[string]bool {
	return map[string]bool{
		sfu.KindMic:    p.CanStreamAudio,
		sfu.KindCamera: p.CanStreamVideo,
		sfu.KindScreen: p.CanShareScreen,
	}
}

// admitFromMember decides whether an event a member's browser sent goes any
// further. Safe to call from any goroutine.
//
// Something refused for want of a permission does go on, marked as such, so that
// the hub can answer it (see answerRefusal).
func (h *Hub) admitFromMember(event *Event) bool {
	if !memberMaySend(event.Type) {
		slog.Warn("dropping websocket event members may not send", "type", event.Type, "user_id", event.SenderID, "room_id", event.RoomID)
		return false
	}
	if event.From != nil && event.From.Kind == domain.RoomKindGame && (isPlaybackControl(event.Type) || event.Type == EventLivePosition) {
		// There is no film to control, and acting on this would give the room one.
		return false
	}
	if !needsPermission(event.Type) || h.roomService == nil {
		return true
	}
	ctx, cancel := context.WithTimeout(context.Background(), permissionCheckTimeout)
	defer cancel()
	permissions, err := h.roomService.MemberPermissions(ctx, event.RoomID, event.SenderID)
	if err != nil || !permits(permissions, event.Type) {
		slog.Warn("refusing websocket event without permission", "type", event.Type, "user_id", event.SenderID, "room_id", event.RoomID, "error", err)
		event.refused = true
		return true
	}
	event.permissions = &permissions
	return true
}

// answerRefusal tells a member's browser that what it sent did not happen. The
// viewer hides controls its user has no permission for, so this is for one that
// has not caught up, and for a check that failed. Must only run on the hub loop.
func (h *Hub) answerRefusal(event *Event) {
	from := event.From
	if !h.rooms[event.RoomID][from] {
		return
	}
	switch event.Type {
	case EventSFUOffer:
		// The browser is waiting for an answer, and the call it is in, if any, is
		// one it may no longer be in.
		h.endCall(from.RoomID, from.UserID, from.Tab, CallNotAllowed)
	case EventChatMessage:
		payload, _ := json.Marshal(ErrorPayload{Refused: event.Type})
		h.sendToClient(from, &Event{
			Type:      EventError,
			RoomID:    from.RoomID,
			TargetID:  from.UserID,
			Payload:   payload,
			Timestamp: time.Now().UnixMilli(),
		})
	default:
		// A playback command. The sender's player has already acted on it, and would
		// otherwise drift off on its own while still claiming to be in sync.
		h.sendToClient(from, h.playbackSyncEvent(from, false))
	}
}
