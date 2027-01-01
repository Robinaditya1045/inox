package ws

import (
	"encoding/json"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/sfu"
)

type EventType string

const (
	EventJoinRoom        EventType = "JOIN_ROOM"
	EventLeaveRoom       EventType = "LEAVE_ROOM"
	EventChatMessage     EventType = "CHAT_MESSAGE"
	EventPlay            EventType = "PLAY"
	EventPause           EventType = "PAUSE"
	EventSeek            EventType = "SEEK"
	EventChangeMedia     EventType = "CHANGE_MEDIA"
	EventSyncPlayback    EventType = "SYNC_PLAYBACK"
	EventWebRTCOffer     EventType = "WEBRTC_OFFER"
	EventWebRTCAnswer    EventType = "WEBRTC_ANSWER"
	EventWebRTCICECand   EventType = "WEBRTC_ICE_CANDIDATE"
	EventSFUJoin         EventType = "SFU_JOIN"
	EventSFUOffer        EventType = "SFU_OFFER"
	EventSFUAnswer       EventType = "SFU_ANSWER"
	EventSFUICECandidate EventType = "SFU_ICE_CANDIDATE"
	// SFU_LEAVE is the browser hanging up. Without it the SFU only notices when the
	// websocket goes, so leaving voice while staying in the room would keep the peer
	// -- and its tile -- alive for everyone else. The server sends it too, to a tab
	// whose call has moved to another of the same person's tabs.
	EventSFULeave EventType = "SFU_LEAVE"
	// SFU_STATE is the browser reporting what the SFU cannot see for itself: a muted
	// microphone still sends (silent) audio.
	EventSFUState EventType = "SFU_STATE"
	// SFU_PEERS is the server's voice roster, broadcast to the whole room so that
	// members who are not in the call still see who is.
	EventSFUPeers EventType = "SFU_PEERS"
	EventError    EventType = "ERROR"

	// Live streaming. A live room follows one member's playhead rather than an
	// offset from the start of a file, so it needs its own small vocabulary.
	EventLivePosition EventType = "LIVE_POSITION" // leader→server, then server→room
	EventLiveLeader   EventType = "LIVE_LEADER"   // server→room on election and handoff
	EventLiveStatus   EventType = "LIVE_STATUS"   // server→room when a channel degrades

	// Play queue. A room can play through a playlist, moving on by itself when a
	// video ends. Members send commands; the hub owns the queue and answers every
	// change with QUEUE_STATE (plus CHANGE_MEDIA when the video changes).
	EventQueueSet     EventType = "QUEUE_SET"     // member→server: start a queue
	EventQueueAdvance EventType = "QUEUE_ADVANCE" // member→server: move to another item
	EventQueueClear   EventType = "QUEUE_CLEAR"   // member→server: stop playing through
	EventQueueState   EventType = "QUEUE_STATE"   // server→room: the queue now

	// SET_RATE changes a VOD room's playback speed. It carries the sender's
	// playhead so the room realigns at the moment the speed changes.
	EventSetRate EventType = "SET_RATE"

	// ROOM_CLOSED tells everyone still in a room that it was deleted; the hub
	// closes their connections right after sending it.
	EventRoomClosed EventType = "ROOM_CLOSED"

	// PRESENCE is the server's list of who is connected to a room right now. It
	// goes to the whole room whenever that list may have changed, so a client
	// replaces its copy rather than patching it from JOIN_ROOM/LEAVE_ROOM, which
	// fire per connection (a second tab closing is not its owner leaving) and miss
	// connections evicted for a full send buffer.
	EventPresence EventType = "PRESENCE"

	// REMOVED_FROM_ROOM tells someone whose membership was just taken away --
	// kicked, or left from another tab -- that they are out. The hub closes
	// their connections to the room right after sending it, since a socket
	// outlives the membership it was opened with.
	EventRemovedFromRoom EventType = "REMOVED_FROM_ROOM"

	// PERMISSIONS_CHANGED tells someone that their role in the room, and so what
	// they may do there, was just changed. Every process also applies it to the
	// call they are in (see applyPermissions).
	EventPermissionsChanged EventType = "PERMISSIONS_CHANGED"

	// VOICE_INVITE asks one person in the room (TargetID) to join the sender in
	// voice; VOICE_INVITE_REPLY carries their answer back to the inviter. Both are
	// relayed only to their target (see admitVoiceInvite).
	EventVoiceInvite      EventType = "VOICE_INVITE"
	EventVoiceInviteReply EventType = "VOICE_INVITE_REPLY"
)

// RemovalReason says why someone was removed from a room.
type RemovalReason string

const (
	RemovalKicked RemovalReason = "kicked"
	RemovalLeft   RemovalReason = "left"
)

// CallEndReason says why the server ended, or would not start, a voice call.
type CallEndReason string

const (
	CallMoved      CallEndReason = "moved"       // joined from another tab
	CallNotAllowed CallEndReason = "not_allowed" // may not speak in this room
)

// Event represents a standardized real-time message exchanged over WebSocket connections.
type Event struct {
	Type       EventType       `json:"type"`
	RoomID     string          `json:"room_id,omitempty"`
	SenderID   string          `json:"sender_id,omitempty"`
	SenderName string          `json:"sender_name,omitempty"`
	TargetID   string          `json:"target_id,omitempty"` // For peer-to-peer WebRTC signaling
	Payload    json.RawMessage `json:"payload,omitempty"`
	Timestamp  int64           `json:"timestamp"`

	// From is the connection a member's event arrived on. SenderID says who sent
	// it, which is not enough for voice signaling: a call runs in one of that
	// person's tabs.
	From *Client `json:"-"`

	// call is set on signaling the SFU produced, and is the call it belongs to.
	call *sfu.Peer

	// refused marks something its sender has no permission for (see
	// admitFromMember).
	refused bool

	// permissions is what the sender may do, on events that were checked for it.
	permissions *domain.Permissions
}

// VideoControlPayload represents sync timestamp and media state for PLAY, PAUSE, SEEK, CHANGE_MEDIA, and SYNC_PLAYBACK events.
//
// Kind selects how the rest of the payload is read. For "vod" the room's position is
// MediaTimeSeconds. For "live" that field is meaningless -- see domain.LivePosition --
// and LivePosition carries the room's position instead.
type VideoControlPayload struct {
	MediaURL         string  `json:"media_url,omitempty"`
	IsPlaying        bool    `json:"is_playing"`
	MediaTimeSeconds float64 `json:"media_time_seconds"`
	LastUpdated      int64   `json:"last_updated,omitempty"` // Epoch millis
	// PlaybackRate is the room's VOD speed, on SET_RATE and SYNC_PLAYBACK. Absent
	// means normal speed.
	PlaybackRate float64 `json:"playback_rate,omitempty"`

	// ── Live only ───────────────────────────────────────────
	Kind         string               `json:"kind,omitempty"`
	LeaderID     string               `json:"leader_id,omitempty"`
	LeaderName   string               `json:"leader_name,omitempty"`
	LivePosition *domain.LivePosition `json:"live_position,omitempty"`
	AgeMillis    int64                `json:"age_ms,omitempty"`
	IsDVR        bool                 `json:"is_dvr,omitempty"`

	// Queue rides along on SYNC_PLAYBACK so that a late joiner learns what the
	// room is playing through along with where it is.
	Queue *domain.PlaybackQueue `json:"queue,omitempty"`

	// FirstIn is set on SYNC_PLAYBACK for the connection that opened an empty
	// room: the media is where the room was left, not something anyone is
	// watching, so the viewer is offered the library to resume or pick anew.
	FirstIn bool `json:"first_in,omitempty"`
}

// QueueSetPayload starts a room playing through a list, at Queue.Index.
type QueueSetPayload struct {
	Queue domain.PlaybackQueue `json:"queue"`
}

// QueueAdvancePayload moves a room's queue on from FromIndex: to ToIndex when
// given, otherwise to the next item.
//
// FromIndex makes the command idempotent. Every member whose video ends sends
// one, and only the first still names the item the room is on; the rest are
// stale by the time they arrive and are dropped, instead of each skipping the
// room one item further.
type QueueAdvancePayload struct {
	FromIndex int  `json:"from_index"`
	ToIndex   *int `json:"to_index,omitempty"`
}

// QueueStatePayload is the room's queue after a change. Queue is null when the
// room is no longer playing through one.
type QueueStatePayload struct {
	Queue *domain.PlaybackQueue `json:"queue"`
}

// LivePositionPayload carries the sync leader's playhead, expressed in the stream's
// own coordinates so that every follower resolves it to the same frame.
//
// AgeMillis, not a timestamp, is deliberate. A client that compares a server-stamped
// time against its own Date.now() inherits the full clock skew between the two
// machines and stays wrong by that amount forever, however often the server
// broadcasts. An age is measured entirely on the server and applied entirely on the
// client, so the only error left is one-way network latency.
type LivePositionPayload struct {
	Position  domain.LivePosition `json:"position"`
	LeaderID  string              `json:"leader_id,omitempty"`
	AgeMillis int64               `json:"age_ms"`

	// Stalled is set by the leader when its own player is buffering. The server keeps
	// extrapolating from the last good position instead of accepting a frozen one,
	// so one viewer's rebuffer does not drag the whole room backwards and then
	// forwards again.
	Stalled bool `json:"stalled,omitempty"`

	// Unable is set by a leader that cannot produce positions at all, rather than
	// one that is momentarily stuck. The server hands leadership to someone else.
	Unable bool `json:"unable,omitempty"`
}

// LiveLeaderPayload announces which member the room is currently following.
type LiveLeaderPayload struct {
	LeaderID   string `json:"leader_id"`
	LeaderName string `json:"leader_name"`
}

// LiveStatusPayload reports upstream health so a dead channel shows an explanation
// rather than a frozen frame.
type LiveStatusPayload struct {
	Status  string `json:"status"`
	Message string `json:"message,omitempty"`
}

// PresencePayload lists everyone connected to a room, one entry per person
// however many tabs they have open.
type PresencePayload struct {
	Users []PresenceUser `json:"users"`
}

// PresenceUser is one connected person. Role is what they connected with; it
// lets a client place someone who joined after it loaded the member list
// until it fetches that list again.
type PresenceUser struct {
	UserID   string      `json:"user_id"`
	Username string      `json:"username"`
	Role     domain.Role `json:"role,omitempty"`
}

// RemovedFromRoomPayload carries why a REMOVED_FROM_ROOM notice was sent.
type RemovedFromRoomPayload struct {
	Reason RemovalReason `json:"reason"`
}

// PermissionsChangedPayload carries someone's new role and permissions.
type PermissionsChangedPayload struct {
	Role        domain.Role        `json:"role"`
	Permissions domain.Permissions `json:"permissions"`
}

// SFULeavePayload says why the server sent SFU_LEAVE.
type SFULeavePayload struct {
	Reason CallEndReason `json:"reason"`
}

// ErrorPayload tells a client that something it sent went no further.
type ErrorPayload struct {
	Refused EventType `json:"refused"`
}

// VoiceInviteReplyPayload is an invitee's answer to a VOICE_INVITE. Letting the
// invite expire sends nothing.
type VoiceInviteReplyPayload struct {
	Accepted bool `json:"accepted"`
}

// ChatPayload represents a room text chat message.
type ChatPayload struct {
	Message string `json:"message"`
}

// SFUSDOPayload represents WebRTC Session Description Protocol (SDP) offer/answer framing for SFU media routing.
type SFUSDOPayload struct {
	SDP  string `json:"sdp"`
	Type string `json:"type"` // "offer" or "answer"
	// Streams is set by the browser on every description it sends: what each
	// stream it publishes is ("mic", "camera" or "screen"), keyed by MediaStream
	// ID. A camera and a screen share are both just video to the SFU otherwise.
	Streams map[string]string `json:"streams,omitempty"`
}

// SFUStatePayload carries a peer's self-reported media state to the server.
type SFUStatePayload struct {
	IsMuted bool `json:"is_muted"`
}

// SFUPeersPayload carries a room's voice roster to every client in it.
type SFUPeersPayload struct {
	Peers []sfu.PeerState `json:"peers"`
}

// SFUICECandidatePayload represents WebRTC ICE candidate framing for NAT traversal.
type SFUICECandidatePayload struct {
	Candidate     string  `json:"candidate"`
	SDPMid        *string `json:"sdpMid,omitempty"`
	SDPMLineIndex *uint16 `json:"sdpMLineIndex,omitempty"`
}
