package ws

// Event routing: what the Run loop does with each event, whether it came
// from a local client or from another process over the Redis bus.

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/observability"
)

func (h *Hub) dispatchEvent(event *Event) {
	if h.sfuManager != nil && event.SenderID != "" && isSFUSignal(event.Type) {
		h.handleSFUSignaling(event)
		return
	}

	if event.refused {
		if h.rooms[event.RoomID][event.From] {
			h.sendToClient(event.From, h.playbackSyncEvent(event.From, false))
		}
		return
	}

	// Server-originated events carry no sender. They are not user input -- the hub
	// itself produced them -- so there is no membership to verify, and running them
	// through the check below drops every one of them: GetRoomAndMember("") always
	// errors. This silently disabled SYNC_PLAYBACK on join and, later, LIVE_LEADER
	// and LIVE_STATUS, in any deployment where roomService is wired.
	if event.SenderID == "" {
		if h.redisEventBus != nil {
			if err := h.redisEventBus.Publish(context.Background(), event); err != nil {
				slog.Error("failed to publish server event to redis", "error", err)
			}
			return
		}
		h.dispatchLocal(event)
		return
	}

	// 1. Verify sender is still an active member using Redis cache to eliminate DB round-trips
	verified := false
	if h.stateRepo != nil {
		v, err := h.stateRepo.IsMemberVerified(context.Background(), event.RoomID, event.SenderID)
		if err == nil && v {
			verified = true
		}
	}

	// 2. Fallback to DB if not in cache (and populate cache)
	if !verified && h.roomService != nil {
		_, _, err := h.roomService.GetRoomAndMember(context.Background(), event.RoomID, event.SenderID)
		if err != nil {
			slog.Warn("dropping websocket event from unauthorized or kicked user", "user_id", event.SenderID, "room_id", event.RoomID)
			return
		}
		if h.stateRepo != nil {
			_ = h.stateRepo.CacheMemberVerification(context.Background(), event.RoomID, event.SenderID)
		}
	}

	if isVoiceInvite(event.Type) && !h.admitVoiceInvite(event) {
		return
	}

	if h.redisEventBus != nil {
		err := h.redisEventBus.Publish(context.Background(), event)
		if err != nil {
			slog.Error("failed to publish event to redis", "error", err)
		}
		// Event will loop back via Subscribe() and hit dispatchLocal
		return
	}

	h.dispatchLocal(event)
}

// dispatchLocal handles processing and sending an event to local connections.
func (h *Hub) dispatchLocal(event *Event) {
	roomClients, ok := h.rooms[event.RoomID]
	if !ok || len(roomClients) == 0 {
		return
	}

	if event.Type == EventRoomClosed {
		h.closeRoomLocal(event)
		return
	}
	if event.Type == EventRemovedFromRoom {
		h.removeMemberLocal(event)
		return
	}

	// Live sync events are folded into room state before fan-out. A position report
	// is rewritten with a fresh age, and dropped outright when it did not come from
	// the room's leader.
	switch event.Type {
	case EventLivePosition:
		if !h.applyLivePosition(event) {
			return
		}
	case EventLiveLeader:
		h.applyLiveLeader(event)
	}

	// Queue commands are not relayed: the hub answers them with the media change
	// and the queue that result.
	if isQueueCommand(event.Type) {
		h.applyQueueCommand(event)
		return
	}

	// A speed change is checked and folded into room state before it is relayed;
	// one the room cannot take is dropped rather than half-applied by clients.
	if event.Type == EventSetRate && !h.applyPlaybackRate(event) {
		return
	}

	if event.Type == EventChangeMedia {
		h.stampMediaKind(event)
	}

	data, err := json.Marshal(event)
	if err != nil {
		slog.Error("failed to serialize event payload for broadcast", "error", err)
		return
	}

	if event.Type == EventChatMessage {
		observability.Global().IncChatMessages()
		if h.chatService != nil && len(event.Payload) > 0 {
			var payload ChatPayload
			if err := json.Unmarshal(event.Payload, &payload); err == nil {
				_, _ = h.chatService.SaveMessage(context.Background(), event.RoomID, event.SenderID, event.SenderName, payload.Message)
			}
		}
	}

	// Update authoritative in-memory playback state when media control events occur
	var stateUpdated, queueChanged bool
	if event.Type == EventPlay {
		var payload VideoControlPayload
		if err := json.Unmarshal(event.Payload, &payload); err == nil {
			state := h.getOrCreatePlaybackState(event.RoomID)
			state.IsPlaying = true
			state.MediaTimeSeconds = payload.MediaTimeSeconds
			state.LastUpdated = time.Now().UnixMilli()
			stateUpdated = true
		}
	} else if event.Type == EventPause {
		var payload VideoControlPayload
		if err := json.Unmarshal(event.Payload, &payload); err == nil {
			state := h.getOrCreatePlaybackState(event.RoomID)
			state.IsPlaying = false
			state.MediaTimeSeconds = payload.MediaTimeSeconds
			state.LastUpdated = time.Now().UnixMilli()
			stateUpdated = true
		}
	} else if event.Type == EventSeek {
		var payload VideoControlPayload
		if err := json.Unmarshal(event.Payload, &payload); err == nil {
			state := h.getOrCreatePlaybackState(event.RoomID)
			state.MediaTimeSeconds = payload.MediaTimeSeconds
			state.LastUpdated = time.Now().UnixMilli()
			stateUpdated = true
		}
	} else if event.Type == EventChangeMedia {
		var payload VideoControlPayload
		if err := json.Unmarshal(event.Payload, &payload); err == nil {
			state := h.getOrCreatePlaybackState(event.RoomID)
			state.MediaURL = payload.MediaURL
			state.Kind = h.kindForMediaURL(payload.MediaURL)
			// A pick from the library arrives paused; the next item of a queue
			// arrives playing (see applyQueueCommand).
			state.IsPlaying = payload.IsPlaying
			state.MediaTimeSeconds = 0
			state.LastUpdated = time.Now().UnixMilli()
			// Each video starts at normal speed, so nobody is dropped into the next
			// one at 3x.
			state.PlaybackRate = 0
			stateUpdated = true

			if reconciled := reconcileQueue(state.Queue, payload.MediaURL); reconciled != state.Queue {
				state.Queue = reconciled
				queueChanged = true
			}

			// Switching media invalidates any live position: the old one names a
			// segment in a stream nobody is watching any more.
			state.LivePosition = nil
			state.LiveReceivedAt = 0
			state.LeaderID = ""
			state.LeaderName = ""
			defer h.ensureLiveLeader(event.RoomID)
			if h.roomService != nil && payload.MediaURL != "" {
				go func(roomID, url string) {
					_ = h.roomService.UpdateRoomMediaURL(context.Background(), roomID, url)
				}(event.RoomID, payload.MediaURL)
			}
		}
		if h.eventAggregator != nil {
			h.eventAggregator.RecordEvent("media_control", &event.RoomID, &event.SenderID, map[string]any{
				"action": string(event.Type),
			})
		}
	}

	if stateUpdated {
		h.persistPlaybackState(event.RoomID)
	}

	evictedAny := false
	for client := range roomClients {
		// If event specifies a TargetID (e.g. peer-to-peer WebRTC SDP signaling), route only to that peer
		if event.TargetID != "" && client.UserID != event.TargetID {
			continue
		}

		select {
		case client.Send <- data:
		default:
			// If client's send buffer is full, evict the slow/unresponsive connection
			close(client.Send)
			delete(roomClients, client)
			evictedAny = true
			observability.Global().IncWSEvictions()
			observability.Global().DecActiveWSConnections()
			// A leader with a full send buffer is exactly the client that gets
			// evicted, so leadership has to move on here as well as on a clean leave.
			evicted := client
			if h.eventAggregator != nil {
				h.eventAggregator.RecordEvent("eviction_occurred", &event.RoomID, &client.UserID, map[string]any{
					"reason": "send buffer overflow",
				})
			}
			if len(roomClients) == 0 {
				h.parkPlaybackState(event.RoomID)
				h.retireRoom(event.RoomID)
			} else {
				h.releaseLiveLeadership(evicted)
			}
		}
	}

	// An evicted connection sends no LEAVE_ROOM, so this is the only way the
	// rest of the room learns its owner may have gone. After the loop, because
	// this fans out to the same clients again.
	if evictedAny {
		h.broadcastPresence(event.RoomID)
	}

	// After the media change itself, so clients have the new video before they
	// are told where it sits in (or that it has left) the queue.
	if queueChanged {
		var queue *domain.PlaybackQueue
		if state, ok := h.playbackStates[event.RoomID]; ok {
			queue = state.Queue
		}
		h.dispatchLocal(queueStateEvent(event.RoomID, queue))
	}
}

// sendToClient delivers an event to one connection, if it is still in the room.
// Like every other delivery it never waits: a full buffer loses the event.
func (h *Hub) sendToClient(client *Client, event *Event) {
	// A connection that has gone has had its Send channel closed.
	if !h.rooms[client.RoomID][client] {
		return
	}
	data, err := json.Marshal(event)
	if err != nil {
		slog.Error("failed to serialize event", "type", event.Type, "room_id", event.RoomID, "error", err)
		return
	}
	select {
	case client.Send <- data:
	default:
	}
}

// deliverRemote hands an event from the Redis event bus to the loop. It waits
// while the loop is busy, holding back that room's subscription rather than
// dropping or reordering its events, and gives up once the subscription is
// cancelled or the hub stops.
func (h *Hub) deliverRemote(ctx context.Context, event *Event) {
	select {
	case h.remoteEvents <- event:
	case <-ctx.Done():
	case <-h.Stop:
	}
}
