package ws

import (
	"context"
	"encoding/json"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/observability"
	"github.com/inox/inox/backend/internal/room"
	"github.com/inox/inox/backend/internal/sfu"
)

// Hub maintains the pool of active WebSocket clients partitioned by room IDs,
// and coordinates real-time event broadcasting across connections.
type Hub struct {
	// Registered clients partitioned by room ID: rooms[roomID][client] = true
	rooms map[string]map[*Client]bool

	// Inbound registration requests from newly connected WebSocket clients.
	Register chan *Client

	// Inbound unregistration requests from disconnecting clients.
	Unregister chan *Client

	// Inbound events from clients waiting to be dispatched to room members.
	Broadcast chan *Event

	// Stop signals the Hub event loop to gracefully shut down and disconnect all clients.
	Stop chan struct{}

	// Optional chat service to persist real-time chat messages to PostgreSQL.
	chatService room.ChatService

	// Optional room service to query and update persisted room media URLs.
	roomService room.RoomService

	// Optional state repository to persist playback state to Redis.
	stateRepo room.StateRepository

	// Authoritative watch party playback state for active rooms.
	playbackStates map[string]*domain.RoomPlaybackState

	// Optional SFU manager to route WebRTC voice and screen share media streams.
	sfuManager *sfu.Manager
	// Optional event aggregator for background analytics persistence.
	eventAggregator *observability.EventAggregator

	// Redis Pub/Sub adapter for scaling horizontally across multiple nodes.
	redisEventBus *RedisEventBus

	// Cancels the Redis subscription for a room when it becomes empty.
	roomCancelFuncs map[string]context.CancelFunc

	// Optional live proxy, used to classify media URLs and to clamp a sync leader's
	// reported position against the real live edge.
	liveEdges LiveEdgeSource

	// liveStatusNotices carries upstream health changes from the proxy's HTTP
	// goroutines into this hub's single-threaded loop, which is the only place room
	// state may be touched.
	liveStatusNotices chan liveStatusNotice

	// sfuSignals carries locally gathered ICE candidates from Pion's goroutines
	// into the same single-threaded loop, for the same reason: delivering one
	// means walking h.rooms.
	sfuSignals chan *Event

	// activityRequests lets other goroutines (the room list handler) ask for a
	// snapshot of which rooms are in use. The snapshot is taken on the loop,
	// the only place h.rooms and h.playbackStates may be read.
	activityRequests chan chan map[string]domain.RoomActivity

	// closeRequests carries the IDs of deleted rooms from HTTP handlers into the
	// loop, which tells the people in them and disconnects them (see CloseRoom).
	closeRequests chan string

	// removeRequests carries members who were just kicked or left from HTTP
	// handlers into the loop, which disconnects them (see RemoveMember).
	removeRequests chan memberRemoval

	// permissionChanges carries members' new permissions from HTTP handlers into the
	// loop, which passes them on and applies them (see PermissionsChanged).
	permissionChanges chan *Event

	// remoteEvents carries events that arrived over the Redis event bus into the
	// loop. The bus reads each room's channel on a goroutine of its own, and
	// delivering an event means walking h.rooms.
	remoteEvents chan *Event

	// inspectRequests lets the telemetry hub ask for per-room metrics, taken on
	// the loop for the same reason as activityRequests.
	inspectRequests chan chan []observability.RoomTelemetry

	// voiceInvites remembers when each member last invited each other member to
	// voice, per room, to enforce voiceInviteCooldown.
	voiceInvites map[string]map[voiceInvitePair]time.Time
}

// NewHub initializes a new Hub instance with buffered channels.
func NewHub() *Hub {
	return &Hub{
		rooms:             make(map[string]map[*Client]bool),
		playbackStates:    make(map[string]*domain.RoomPlaybackState),
		roomCancelFuncs:   make(map[string]context.CancelFunc),
		Register:          make(chan *Client),
		Unregister:        make(chan *Client),
		Broadcast:         make(chan *Event, 256),
		Stop:              make(chan struct{}),
		liveStatusNotices: make(chan liveStatusNotice, 64),
		sfuSignals:        make(chan *Event, 256),
		activityRequests:  make(chan chan map[string]domain.RoomActivity),
		closeRequests:     make(chan string, 64),
		removeRequests:    make(chan memberRemoval, 64),
		permissionChanges: make(chan *Event, 64),
		remoteEvents:      make(chan *Event, 256),
		inspectRequests:   make(chan chan []observability.RoomTelemetry),
		voiceInvites:      make(map[string]map[voiceInvitePair]time.Time),
	}
}

// Shutdown initiates a graceful teardown of the WebSocket Hub.
func (h *Hub) Shutdown() {
	close(h.Stop)
}

// SetChatService wires the persistence layer for archiving room chat messages.
func (h *Hub) SetChatService(cs room.ChatService) {
	h.chatService = cs
}

// SetRoomService wires the room management service for persisting media URL changes.
func (h *Hub) SetRoomService(rs room.RoomService) {
	h.roomService = rs
}

// SetStateRepository wires the Redis state repository for room playback state.
func (h *Hub) SetStateRepository(sr room.StateRepository) {
	h.stateRepo = sr
}

// SetSFUManager wires the Selective Forwarding Unit for voice chat and video routing.
func (h *Hub) SetSFUManager(mgr *sfu.Manager) {
	h.sfuManager = mgr
	mgr.SetStateHandler(h.broadcastVoiceRoster)
}

// SetEventAggregator wires the background telemetry event worker for historical analytics persistence.
func (h *Hub) SetEventAggregator(ea *observability.EventAggregator) {
	h.eventAggregator = ea
}

// SetRedisEventBus wires the Redis Pub/Sub event bus.
func (h *Hub) SetRedisEventBus(bus *RedisEventBus) {
	h.redisEventBus = bus
}

func (h *Hub) getOrCreatePlaybackState(roomID string) *domain.RoomPlaybackState {
	state, ok := h.playbackStates[roomID]
	if !ok {
		// 1. Try to load from Redis state repository
		if h.stateRepo != nil {
			if s, err := h.stateRepo.GetPlaybackState(context.Background(), roomID); err == nil && s != nil {
				// State persisted before this room last changed media may carry no
				// kind; the media URL is authoritative, so re-derive it.
				s.Kind = h.kindForMediaURL(s.MediaURL)
				resumeParkedState(s, time.Now().UnixMilli())
				h.playbackStates[roomID] = s
				return s
			}
		}

		// 2. Fallback to database media URL if not in Redis
		mediaURL := "https://media.w3.org/2010/05/bunny/movie.mp4"
		if h.roomService != nil {
			if r, err := h.roomService.GetRoomByID(context.Background(), roomID); err == nil && r != nil && r.CurrentMediaURL != "" {
				mediaURL = r.CurrentMediaURL
			}
		}
		state = &domain.RoomPlaybackState{
			MediaURL:         mediaURL,
			Kind:             h.kindForMediaURL(mediaURL),
			IsPlaying:        false,
			MediaTimeSeconds: 0,
			LastUpdated:      time.Now().UnixMilli(),
		}
		h.playbackStates[roomID] = state
		// A copy, not state itself: the loop goes on changing it.
		h.persistPlaybackState(roomID)
	}
	return state
}

// Run executes the central event loop of the Hub.
//
// By processing all map modifications and event routing inside a single goroutine via select,
// the Hub achieves 100% thread safety without requiring any sync.Mutex locks!
func (h *Hub) Run() {
	// Recovers leadership for rooms whose leader vanished without a clean handoff:
	// a crashed node, an evicted connection, or a claim that lapsed because the
	// leader stopped publishing.
	leadershipSweep := time.NewTicker(liveLeadershipSweepInterval)
	defer leadershipSweep.Stop()

	for {
		select {
		case client := <-h.Register:
			h.registerClient(client)

		case client := <-h.Unregister:
			h.unregisterClient(client)

		case event := <-h.Broadcast:
			h.dispatchEvent(event)

		case notice := <-h.liveStatusNotices:
			h.broadcastLiveChannelStatus(notice)

		case signal := <-h.sfuSignals:
			if signal.call != nil {
				h.sendToCall(signal)
			} else {
				h.dispatchEvent(signal)
			}

		case <-leadershipSweep.C:
			h.sweepLiveLeadership()

		case reply := <-h.activityRequests:
			reply <- h.snapshotActivity()

		case roomID := <-h.closeRequests:
			h.dispatchEvent(&Event{Type: EventRoomClosed, RoomID: roomID, Timestamp: time.Now().UnixMilli()})

		case removal := <-h.removeRequests:
			h.dispatchEvent(removalEvent(removal))

		case event := <-h.permissionChanges:
			h.dispatchEvent(event)

		case event := <-h.remoteEvents:
			h.dispatchLocal(event)

		case reply := <-h.inspectRequests:
			reply <- h.snapshotTelemetry()

		case <-h.Stop:
			h.shutdownAll()
			return
		}
	}
}

func (h *Hub) shutdownAll() {
	slog.Info("draining all active websocket connections across rooms...")
	if h.sfuManager != nil {
		h.sfuManager.Shutdown()
	}
	for roomID, clients := range h.rooms {
		for client := range clients {
			close(client.Send)
			if client.Conn != nil {
				_ = client.Conn.Close()
			}
		}
		if cancel, ok := h.roomCancelFuncs[roomID]; ok {
			cancel()
			delete(h.roomCancelFuncs, roomID)
		}
		delete(h.rooms, roomID)
	}
	slog.Info("websocket hub shutdown complete")
}

func (h *Hub) registerClient(client *Client) {
	if client.Tab == "" {
		client.Tab = uuid.NewString()
	}
	firstIn := h.rooms[client.RoomID] == nil
	if firstIn {
		h.rooms[client.RoomID] = make(map[*Client]bool)
		observability.Global().IncActiveRooms()

		if h.redisEventBus != nil {
			ctx, cancel := context.WithCancel(context.Background())
			h.roomCancelFuncs[client.RoomID] = cancel
			h.redisEventBus.Subscribe(ctx, client.RoomID)
		}
	}
	h.rooms[client.RoomID][client] = true
	observability.Global().IncActiveWSConnections()

	slog.Info("client joined room hub", "room_id", client.RoomID, "user_id", client.UserID, "username", client.Username)

	if h.eventAggregator != nil {
		h.eventAggregator.RecordEvent("user_joined", &client.RoomID, &client.UserID, map[string]any{
			"username": client.Username,
		})
	}

	// Notify existing participants that a new peer joined
	joinEvt := &Event{
		Type:       EventJoinRoom,
		RoomID:     client.RoomID,
		SenderID:   client.UserID,
		SenderName: client.Username,
	}
	h.dispatchEvent(joinEvt)
	h.broadcastPresence(client.RoomID)

	if client.Kind != domain.RoomKindGame {
		// A live room needs someone to follow before the newcomer is told where the room
		// is, so that the sync payload below can name the leader.
		h.ensureLiveLeader(client.RoomID)

		// Send authoritative playback synchronization state directly to the newly joined peer
		h.dispatchEvent(h.playbackSyncEvent(client, firstIn))
	}

	// Who is already in voice. The roster is only broadcast when it changes, so
	// without this a late arrival sees an empty call until someone joins or leaves.
	h.sendVoiceRoster(client)
	h.resumeCall(client)
}

// playbackSyncEvent tells one member what the room is playing and where it is.
func (h *Hub) playbackSyncEvent(client *Client, firstIn bool) *Event {
	state := h.getOrCreatePlaybackState(client.RoomID)
	syncPayload, _ := json.Marshal(VideoControlPayload{
		MediaURL:         state.MediaURL,
		Kind:             string(state.Kind),
		IsPlaying:        state.IsPlaying,
		MediaTimeSeconds: state.MediaTimeSeconds,
		LastUpdated:      state.LastUpdated,
		PlaybackRate:     state.PlaybackRate,
		LeaderID:         state.LeaderID,
		LeaderName:       state.LeaderName,
		LivePosition:     state.LivePosition,
		AgeMillis:        state.LiveAgeMillis(time.Now().UnixMilli()),
		Queue:            state.Queue,
		FirstIn:          firstIn,
	})
	return &Event{
		Type:      EventSyncPlayback,
		RoomID:    client.RoomID,
		TargetID:  client.UserID,
		Payload:   syncPayload,
		Timestamp: time.Now().UnixMilli(),
	}
}

func (h *Hub) unregisterClient(client *Client) {
	roomClients, ok := h.rooms[client.RoomID]
	if !ok {
		return
	}

	if _, exists := roomClients[client]; exists {
		delete(roomClients, client)
		close(client.Send)
		observability.Global().DecActiveWSConnections()

		slog.Info("client left room hub", "room_id", client.RoomID, "user_id", client.UserID)

		if h.eventAggregator != nil {
			h.eventAggregator.RecordEvent("user_left", &client.RoomID, &client.UserID, map[string]any{
				"username": client.Username,
			})
		}

		// Clean up empty rooms from memory
		if len(roomClients) == 0 {
			h.parkPlaybackState(client.RoomID)
			h.retireRoom(client.RoomID)
		} else {
			h.hangUpDeparted(client)
			// If the departing client was driving a live room, elect a replacement
			// now rather than leaving the room uncorrected until the claim expires.
			h.releaseLiveLeadership(client)
			// Notify remaining room participants
			leaveEvt := &Event{
				Type:       EventLeaveRoom,
				RoomID:     client.RoomID,
				SenderID:   client.UserID,
				SenderName: client.Username,
			}
			h.dispatchEvent(leaveEvt)
			h.broadcastPresence(client.RoomID)
		}
	}
}

// emptyRoomGrace is how long a room can sit empty and still be playing when
// someone comes back: long enough to cover a lone viewer's connection dropping
// and reconnecting, which would otherwise pause their film.
const emptyRoomGrace = 30 * time.Second

// parkPlaybackState saves a room's playback as its last viewer leaves, for
// whoever opens it next. A room nobody is watching does not play on, so a
// playing VOD is pinned to where it got to; without that, the next arrival
// would be placed as many hours in as the room sat empty. Must only run on the
// hub loop, before retireRoom. Not used when a room is deleted: its state is
// being cleared, and a late write would bring it back.
func (h *Hub) parkPlaybackState(roomID string) {
	state, ok := h.playbackStates[roomID]
	if !ok {
		return
	}
	now := time.Now().UnixMilli()
	if state.IsPlaying && state.Kind != domain.MediaKindLive {
		state.MediaTimeSeconds += float64(now-state.LastUpdated) / 1000 * state.Rate()
		state.LastUpdated = now
	}
	state.EmptiedAt = now
	h.persistPlaybackState(roomID)
}

// resumeParkedState readies state parked by parkPlaybackState for the room's
// next arrival: paused where it was left, unless the room was only empty for a
// moment. State saved without being parked (a crash, or the park still in
// flight) is taken as it is.
func resumeParkedState(s *domain.RoomPlaybackState, nowMillis int64) {
	if s.EmptiedAt <= 0 {
		return
	}
	if s.IsPlaying && s.Kind != domain.MediaKindLive && nowMillis-s.EmptiedAt > emptyRoomGrace.Milliseconds() {
		s.IsPlaying = false
	}
	s.EmptiedAt = 0
}

// retireRoom forgets a room nobody is connected to any more. Must only run on
// the hub loop.
func (h *Hub) retireRoom(roomID string) {
	// Drop the leadership claim before the room state goes: otherwise it
	// outlives the room, and the next person to join adopts a leader who
	// is not there instead of triggering an election.
	if state, ok := h.playbackStates[roomID]; ok && state.LeaderID != "" {
		h.dropLeaderClaim(roomID, state.LeaderID)
	}
	delete(h.rooms, roomID)
	delete(h.playbackStates, roomID)
	delete(h.voiceInvites, roomID)

	if cancel, ok := h.roomCancelFuncs[roomID]; ok {
		cancel()
		delete(h.roomCancelFuncs, roomID)
	}

	observability.Global().DecActiveRooms()
	if h.sfuManager != nil {
		h.sfuManager.RemoveRoom(roomID)
	}
}
