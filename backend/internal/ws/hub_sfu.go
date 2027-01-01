package ws

// WebRTC signalling between room clients and the SFU. Only SDP and ICE pass
// through here; the media itself flows through sfu.Manager.

import (
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/inox/inox/backend/internal/sfu"
	"github.com/pion/webrtc/v4"
)

// sendVoiceRoster gives one client the room's current voice roster.
func (h *Hub) sendVoiceRoster(client *Client) {
	if h.sfuManager == nil {
		return
	}
	sfuRoom, err := h.sfuManager.GetRoom(client.RoomID)
	if err != nil {
		return
	}
	roster := sfuRoom.Roster()
	if len(roster) == 0 {
		return
	}
	payload, err := json.Marshal(SFUPeersPayload{Peers: roster})
	if err != nil {
		return
	}
	h.sendToClient(client, &Event{
		Type:      EventSFUPeers,
		RoomID:    client.RoomID,
		TargetID:  client.UserID,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	})
}

// isSFUSignal reports whether an event is browser-to-SFU signaling, which is
// handled by the media layer instead of being fanned out to the room.
func isSFUSignal(t EventType) bool {
	switch t {
	case EventSFUOffer, EventSFUAnswer, EventSFUICECandidate, EventSFULeave, EventSFUState:
		return true
	}
	return false
}

// A person has one voice call per room, and sfu.Peer.ID is the tab it runs in.

// callOf returns someone's voice call in a room, or nil.
func (h *Hub) callOf(roomID, userID string) *sfu.Peer {
	if h.sfuManager == nil {
		return nil
	}
	sfuRoom, err := h.sfuManager.GetRoom(roomID)
	if err != nil {
		return nil
	}
	peer, err := sfuRoom.GetPeer(userID)
	if err != nil {
		return nil
	}
	return peer
}

// tabConnections lists the sockets a browser tab has to a room. There are two
// while one that died without closing waits to time out and the tab is already
// back on another.
func (h *Hub) tabConnections(roomID, userID, tab string) []*Client {
	var found []*Client
	for client := range h.rooms[roomID] {
		if client.UserID == userID && client.Tab == tab {
			found = append(found, client)
		}
	}
	return found
}

// sendToCall delivers signaling from the SFU to the tab the call is running in.
// Signaling from a call that has since ended or been replaced is dropped: it would
// only confuse the one that followed.
func (h *Hub) sendToCall(event *Event) {
	if h.callOf(event.RoomID, event.TargetID) != event.call {
		return
	}
	for _, client := range h.tabConnections(event.RoomID, event.TargetID, event.call.ID) {
		h.sendToClient(client, event)
	}
}

// resumeCall catches a tab that has just reconnected up with its call, if it is in
// one. An offer the SFU sent into the dead socket was never answered, and until it
// is the call can take no further changes.
func (h *Hub) resumeCall(client *Client) {
	call := h.callOf(client.RoomID, client.UserID)
	if call == nil || call.ID != client.Tab {
		return
	}
	offer := call.PendingOffer()
	if offer == nil {
		return
	}
	payload, _ := json.Marshal(SFUSDOPayload{SDP: offer.SDP, Type: "offer"})
	h.sendToClient(client, &Event{
		Type:      EventSFUOffer,
		RoomID:    client.RoomID,
		TargetID:  client.UserID,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	})
}

// hangUpDeparted ends the call of a connection that has just left the room, unless
// its tab is still connected on another socket or the call is in another tab.
func (h *Hub) hangUpDeparted(client *Client) {
	call := h.callOf(client.RoomID, client.UserID)
	if call == nil || len(h.tabConnections(client.RoomID, client.UserID, call.ID)) > 0 {
		return
	}
	// A call whose tab is between sockets, its last one evicted for a full send
	// buffer, is kept while the person is still here in another tab.
	if call.ID != client.Tab && h.hasLocalClient(client.RoomID, client.UserID) {
		return
	}
	if sfuRoom, err := h.sfuManager.GetRoom(client.RoomID); err == nil {
		sfuRoom.RemovePeer(call)
	}
}

// endCall takes a tab out of voice and tells it why. The tab may not have got as
// far as having a call.
func (h *Hub) endCall(roomID, userID, tab string, reason CallEndReason) {
	if call := h.callOf(roomID, userID); call != nil && call.ID == tab {
		if sfuRoom, err := h.sfuManager.GetRoom(roomID); err == nil {
			sfuRoom.RemovePeer(call)
		}
	}
	payload, _ := json.Marshal(SFULeavePayload{Reason: reason})
	for _, client := range h.tabConnections(roomID, userID, tab) {
		h.sendToClient(client, &Event{
			Type:      EventSFULeave,
			RoomID:    roomID,
			TargetID:  userID,
			Payload:   payload,
			Timestamp: time.Now().UnixMilli(),
		})
	}
}

// applyPermissions brings the call a member is in, if any, into line with their
// new permissions.
func (h *Hub) applyPermissions(event *Event) {
	var payload PermissionsChangedPayload
	if err := json.Unmarshal(event.Payload, &payload); err != nil {
		return
	}
	call := h.callOf(event.RoomID, event.TargetID)
	if call == nil {
		return
	}
	if !payload.Permissions.CanStreamAudio {
		h.endCall(event.RoomID, event.TargetID, call.ID, CallNotAllowed)
		return
	}
	if sfuRoom, err := h.sfuManager.GetRoom(event.RoomID); err == nil {
		sfuRoom.Permit(call, publishableKinds(payload.Permissions))
	}
}

// errCallMoved reports an offer for a call that another tab has taken over.
var errCallMoved = errors.New("call has moved to another tab")

// callForOffer returns the call an offer belongs to, starting one if need be. An
// offer from a second tab moves the call there.
func (h *Hub) callForOffer(sfuRoom *sfu.Room, from *Client, offer webrtc.SessionDescription) (*sfu.Peer, error) {
	// A tab that was renegotiating as it lost its call would otherwise take it
	// straight back, and then hang up on hearing that it had moved.
	if from.movedSession != 0 && from.movedSession == sfu.SessionID(&offer) {
		return nil, errCallMoved
	}

	if peer := h.callOf(from.RoomID, from.UserID); peer != nil {
		// A peer left over from a browser that vanished without hanging up cannot
		// answer a new call; an offer means the user is starting over.
		if peer.ID == from.Tab && peer.Usable() {
			return peer, nil
		}
		slog.Info("replacing sfu peer", "user_id", from.UserID, "room_id", from.RoomID)
		if peer.ID == from.Tab {
			sfuRoom.RemovePeer(peer)
		} else {
			session := sfu.SessionID(peer.PC.RemoteDescription())
			for _, client := range h.tabConnections(from.RoomID, from.UserID, peer.ID) {
				client.movedSession = session
			}
			h.endCall(from.RoomID, from.UserID, peer.ID, CallMoved)
		}
	}

	peer, err := sfuRoom.NewPeer(from.Tab, from.UserID, from.Username)
	if err != nil {
		return nil, err
	}
	// The browser can only reach the SFU via candidates the SFU tells it
	// about. CreateAnswer returns before gathering finishes, so the answer
	// SDP carries none of them and this callback is the only delivery path;
	// without it every peer connection stalls in "checking" and fails.
	// Wired before the offer is processed so no candidate is missed.
	h.trickleLocalCandidates(peer, from.RoomID)
	// Subscriptions made after this peer is connected -- someone else joining,
	// or starting a screen share -- need a fresh offer from the SFU. This is how
	// it reaches the browser.
	h.signalSFUOffers(peer, from.RoomID)
	sfuRoom.AddPeer(peer)
	return peer, nil
}

func (h *Hub) handleSFUSignaling(event *Event) {
	from := event.From
	// Signaling can still be queued when its connection goes, and must not start a
	// call nobody is in.
	if from == nil || !h.rooms[event.RoomID][from] {
		return
	}
	sfuRoom := h.sfuManager.GetOrCreateRoom(event.RoomID)

	if event.Type == EventSFUOffer {
		h.answerSFUOffer(sfuRoom, event)
		return
	}

	// Only an offer starts a call. Stray candidates or state updates from a peer
	// that has already hung up must not resurrect it. And only the tab the call is
	// in speaks for it: one whose call has moved may still be hanging up.
	peer, err := sfuRoom.GetPeer(event.SenderID)
	if err != nil || peer.ID != from.Tab {
		return
	}

	switch event.Type {
	case EventSFULeave:
		sfuRoom.RemovePeer(peer)

	case EventSFUAnswer:
		var sdpPayload SFUSDOPayload
		if err := json.Unmarshal(event.Payload, &sdpPayload); err != nil {
			return
		}
		// An answer can start media too: a track the browser attached to a
		// transceiver that the SFU's offer covers starts flowing with the answer.
		if sdpPayload.Streams != nil {
			peer.DeclareStreams(sdpPayload.Streams)
		}
		if err := peer.HandleAnswer(webrtc.SessionDescription{SDP: sdpPayload.SDP, Type: webrtc.SDPTypeAnswer}); err != nil {
			slog.Error("failed to apply sfu answer", "user_id", event.SenderID, "error", err)
		}

	case EventSFUICECandidate:
		var candPayload SFUICECandidatePayload
		if err := json.Unmarshal(event.Payload, &candPayload); err != nil {
			return
		}
		_ = peer.AddICECandidate(webrtc.ICECandidateInit{
			Candidate:     candPayload.Candidate,
			SDPMid:        candPayload.SDPMid,
			SDPMLineIndex: candPayload.SDPMLineIndex,
		})

	case EventSFUState:
		var statePayload SFUStatePayload
		if err := json.Unmarshal(event.Payload, &statePayload); err != nil {
			return
		}
		sfuRoom.SetMuted(event.SenderID, statePayload.IsMuted)
	}
}

func (h *Hub) answerSFUOffer(sfuRoom *sfu.Room, event *Event) {
	var sdpPayload SFUSDOPayload
	if err := json.Unmarshal(event.Payload, &sdpPayload); err != nil {
		return
	}
	offer := webrtc.SessionDescription{SDP: sdpPayload.SDP, Type: webrtc.SDPTypeOffer}
	peer, err := h.callForOffer(sfuRoom, event.From, offer)
	if errors.Is(err, errCallMoved) {
		return
	}
	if err != nil {
		slog.Error("failed to initialize sfu peer", "user_id", event.SenderID, "error", err)
		return
	}
	// Before the offer is applied, which is what lets its media start arriving.
	if event.permissions != nil {
		sfuRoom.Permit(peer, publishableKinds(*event.permissions))
	}
	if sdpPayload.Streams != nil {
		peer.DeclareStreams(sdpPayload.Streams)
	}
	answer, err := peer.HandleOffer(offer)
	if err != nil {
		// A collision is expected and self-healing: the browser rolls its own
		// offer back, answers the SFU's, and offers again afterwards.
		if !errors.Is(err, sfu.ErrOfferCollision) {
			slog.Error("failed to answer sfu offer", "user_id", event.SenderID, "error", err)
		}
		return
	}
	respBytes, _ := json.Marshal(SFUSDOPayload{SDP: answer.SDP, Type: "answer"})
	h.sendToClient(event.From, &Event{
		Type:      EventSFUAnswer,
		RoomID:    event.RoomID,
		TargetID:  event.SenderID,
		Payload:   respBytes,
		Timestamp: event.Timestamp,
	})
	// Tracks that were attached before this exchange but did not fit in the
	// answer -- a third person's microphone, a share already in progress -- are
	// flushed here, now that the connection is established.
	peer.Negotiate()
}

// signalSFUOffers installs the transport for server-initiated renegotiation.
// Pion produces these offers on its own goroutines, so they go through the same
// channel as gathered candidates rather than touching h.rooms directly.
func (h *Hub) signalSFUOffers(peer *sfu.Peer, roomID string) {
	peer.SetSignaler(func(sdp webrtc.SessionDescription) {
		payload, err := json.Marshal(SFUSDOPayload{SDP: sdp.SDP, Type: "offer"})
		if err != nil {
			slog.Error("failed to marshal sfu renegotiation offer", "user_id", peer.UserID, "error", err)
			return
		}
		h.queueSFUSignal(&Event{
			Type:      EventSFUOffer,
			RoomID:    roomID,
			TargetID:  peer.UserID,
			call:      peer,
			Payload:   payload,
			Timestamp: time.Now().UnixMilli(),
		}, "renegotiation offer")
	})
}

// broadcastVoiceRoster publishes a room's voice roster to everyone in it. The SFU
// calls this from its own goroutines whenever the roster changes.
func (h *Hub) broadcastVoiceRoster(roomID string, peers []sfu.PeerState) {
	payload, err := json.Marshal(SFUPeersPayload{Peers: peers})
	if err != nil {
		slog.Error("failed to marshal sfu voice roster", "room_id", roomID, "error", err)
		return
	}
	h.queueSFUSignal(&Event{
		Type:      EventSFUPeers,
		RoomID:    roomID,
		Payload:   payload,
		Timestamp: time.Now().UnixMilli(),
	}, "voice roster")
}

// queueSFUSignal hands an event produced outside the hub loop to that loop.
func (h *Hub) queueSFUSignal(event *Event, kind string) {
	select {
	case h.sfuSignals <- event:
	default:
		slog.Error("dropped sfu signal; buffer full", "kind", kind, "room_id", event.RoomID, "target_id", event.TargetID)
	}
}

// trickleLocalCandidates forwards each ICE candidate the SFU gathers to the peer
// that offered, as an SFU_ICE_CANDIDATE event the client already knows how to apply.
func (h *Hub) trickleLocalCandidates(peer *sfu.Peer, roomID string) {
	peer.PC.OnICECandidate(func(candidate *webrtc.ICECandidate) {
		// A nil candidate marks the end of gathering, not a candidate to send.
		if candidate == nil {
			return
		}

		init := candidate.ToJSON()
		payload, err := json.Marshal(SFUICECandidatePayload{
			Candidate:     init.Candidate,
			SDPMid:        init.SDPMid,
			SDPMLineIndex: init.SDPMLineIndex,
		})
		if err != nil {
			slog.Error("failed to marshal sfu ice candidate", "user_id", peer.UserID, "error", err)
			return
		}

		h.queueSFUSignal(&Event{
			Type:      EventSFUICECandidate,
			RoomID:    roomID,
			TargetID:  peer.UserID,
			call:      peer,
			Payload:   payload,
			Timestamp: time.Now().UnixMilli(),
		}, "ice candidate")
	})
}
