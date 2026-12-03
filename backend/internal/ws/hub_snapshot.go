package ws

// Read-only views of hub state for other goroutines (the room list, the
// telemetry hub). Hub state belongs to the Run loop, so these ask it for a
// snapshot rather than reading the maps themselves.

import (
	"context"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/observability"
)

// RoomActivity reports every room with someone connected to this process: how many
// people are in it and what it is playing. Safe to call from any goroutine, since
// the snapshot is taken on the hub's own loop. It gives up when ctx does, so a busy
// or stopped hub costs the caller its deadline rather than hanging it.
//
// Only this process's connections are counted. With the Redis event bus a room's
// clients can be spread over several processes; each reports its own share.
func (h *Hub) RoomActivity(ctx context.Context) (map[string]domain.RoomActivity, error) {
	// Buffered so the loop never blocks replying to a caller that has given up.
	reply := make(chan map[string]domain.RoomActivity, 1)
	select {
	case h.activityRequests <- reply:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	select {
	case snapshot := <-reply:
		return snapshot, nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// snapshotActivity must only run on the hub loop.
func (h *Hub) snapshotActivity() map[string]domain.RoomActivity {
	out := make(map[string]domain.RoomActivity, len(h.rooms))
	for roomID, clients := range h.rooms {
		if len(clients) == 0 {
			continue
		}
		users := make(map[string]struct{}, len(clients))
		for client := range clients {
			users[client.UserID] = struct{}{}
		}
		activity := domain.RoomActivity{Viewers: len(users)}
		// Read the map directly rather than through getOrCreatePlaybackState: that
		// can reach Redis and Postgres, which must not happen inside the loop for
		// a read-only lobby query.
		if state, ok := h.playbackStates[roomID]; ok {
			activity.IsPlaying = state.IsPlaying
			activity.MediaURL = state.MediaURL
			activity.Kind = state.Kind
		}
		out[roomID] = activity
	}
	return out
}

// inspectTimeout bounds how long a telemetry snapshot waits on the hub. The
// telemetry hub samples every two seconds, so a missed sample costs nothing.
const inspectTimeout = time.Second

// InspectRooms satisfies the observability.RoomInspector interface to report
// active watch party metrics. The telemetry hub calls it from its own goroutine,
// so, like RoomActivity, the snapshot is taken on the loop; a busy or stopped
// hub yields no rooms rather than a hung sample.
func (h *Hub) InspectRooms() []observability.RoomTelemetry {
	ctx, cancel := context.WithTimeout(context.Background(), inspectTimeout)
	defer cancel()
	// Buffered so the loop never blocks replying to a caller that has given up.
	reply := make(chan []observability.RoomTelemetry, 1)
	select {
	case h.inspectRequests <- reply:
	case <-ctx.Done():
		return nil
	}
	select {
	case rooms := <-reply:
		return rooms
	case <-ctx.Done():
		return nil
	}
}

// snapshotTelemetry must only run on the hub loop.
func (h *Hub) snapshotTelemetry() []observability.RoomTelemetry {
	var rooms []observability.RoomTelemetry
	for roomID, clients := range h.rooms {
		// Read directly, as snapshotActivity does: getOrCreatePlaybackState can
		// reach Redis and Postgres, and a dashboard sample must not stall the loop.
		state, ok := h.playbackStates[roomID]
		if !ok {
			state = &domain.RoomPlaybackState{}
		}
		sfuPeersCount := 0
		if h.sfuManager != nil {
			if sfuRoom, err := h.sfuManager.GetRoom(roomID); err == nil {
				sfuPeersCount = sfuRoom.GetPeerCount()
			}
		}
		qoe := observability.CalculateQoE(len(clients), state.IsPlaying, state.MediaURL, observability.Global().GetSnapshot().WSEvictionsTotal)
		rooms = append(rooms, observability.RoomTelemetry{
			RoomID:           roomID,
			ParticipantCount: len(clients),
			IsPlaying:        state.IsPlaying,
			MediaURL:         state.MediaURL,
			MediaTimeSeconds: state.MediaTimeSeconds,
			SFUPeersCount:    sfuPeersCount,
			QoEScore:         qoe,
		})
	}
	return rooms
}
