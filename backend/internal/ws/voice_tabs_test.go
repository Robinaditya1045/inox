package ws_test

import (
	"encoding/json"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/sfu"
	"github.com/inox/inox/backend/internal/ws"
	"github.com/pion/webrtc/v4"
)

// callFrom joins voice from one tab and waits for the answer to reach that tab.
func callFrom(t *testing.T, b *tab) *webrtc.PeerConnection {
	t.Helper()
	browser, offer := newBrowserOffer(t)
	b.send(t, ws.EventSFUOffer, "", offer)
	acceptAnswer(t, b, browser)
	return browser
}

func acceptAnswer(t *testing.T, b *tab, browser *webrtc.PeerConnection) {
	t.Helper()
	var answer ws.SFUSDOPayload
	if err := json.Unmarshal(awaitEvent(t, b.events, ws.EventSFUAnswer, 3*time.Second).Payload, &answer); err != nil {
		t.Fatalf("decode answer: %v", err)
	}
	if err := browser.SetRemoteDescription(webrtc.SessionDescription{SDP: answer.SDP, Type: webrtc.SDPTypeAnswer}); err != nil {
		t.Fatalf("apply answer: %v", err)
	}
}

// expectMutable mutes from one tab and waits for the room to be told, which only
// happens while that tab's call is up.
func expectMutable(t *testing.T, b *tab, watcher *tab, userID string, muted bool) {
	t.Helper()
	b.send(t, ws.EventSFUState, "", ws.SFUStatePayload{IsMuted: muted})
	deadline := time.Now().Add(3 * time.Second)
	for time.Now().Before(deadline) {
		roster := decodeRoster(t, awaitEvent(t, watcher.events, ws.EventSFUPeers, 3*time.Second))
		if len(roster) == 1 && roster[0].UserID == userID && roster[0].IsMuted == muted {
			return
		}
	}
	t.Fatalf("%s's call did not report muted=%v", userID, muted)
}

// voiceHub returns a hub with voice, not yet running.
func voiceHub() (*ws.Hub, *sfu.Manager) {
	hub := ws.NewHub()
	manager := sfu.NewManager()
	hub.SetSFUManager(manager)
	return hub, manager
}

func TestVoiceWorksWithTheRoomOpenInOtherTabs(t *testing.T) {
	hub, _ := voiceHub()
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	bob := openTab(t, hub, "room-tabs", "bob")
	idle := make([]*tab, 5)
	for i := range idle {
		idle[i] = openTab(t, hub, "room-tabs", "alice")
	}
	calling := openTab(t, hub, "room-tabs", "alice")

	callFrom(t, calling)
	for _, other := range idle {
		expectNoEvent(t, other.events, ws.EventSFUAnswer, 20*time.Millisecond)
	}

	// Closing tabs that are not in the call leaves it up.
	for _, other := range idle {
		_ = other.conn.Close()
		awaitEvent(t, bob.events, ws.EventLeaveRoom, 2*time.Second)
	}
	expectMutable(t, calling, bob, "alice", true)

	// Closing the one that is ends it.
	_ = calling.conn.Close()
	deadline := time.Now().Add(3 * time.Second)
	for len(decodeRoster(t, awaitEvent(t, bob.events, ws.EventSFUPeers, 3*time.Second))) != 0 {
		if time.Now().After(deadline) {
			t.Fatal("alice stayed in the call after closing the tab it was in")
		}
	}
}

func TestJoiningVoiceFromAnotherTabMovesTheCall(t *testing.T) {
	hub, _ := voiceHub()
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	bob := openTab(t, hub, "room-move", "bob")
	first := openTab(t, hub, "room-move", "alice")
	second := openTab(t, hub, "room-move", "alice")

	callFrom(t, first)
	callFrom(t, second)
	awaitEvent(t, first.events, ws.EventSFULeave, 2*time.Second)

	// Nothing the first tab still sends, or does, touches the call it lost.
	first.send(t, ws.EventSFULeave, "", struct{}{})
	expectMutable(t, second, bob, "alice", true)
	_ = first.conn.Close()
	awaitEvent(t, bob.events, ws.EventLeaveRoom, 2*time.Second)
	expectMutable(t, second, bob, "alice", false)
}

// A tab can lose its call while it is renegotiating it. The offer it had already
// sent arrives after the move, and must not take the call back: that tab is about
// to hear that it moved, and hang up.
func TestALateOfferDoesNotTakeAMovedCallBack(t *testing.T) {
	hub, _ := voiceHub()
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	bob := openTab(t, hub, "room-late", "bob")
	first := openTab(t, hub, "room-late", "alice")
	second := openTab(t, hub, "room-late", "alice")

	browser := callFrom(t, first)
	callFrom(t, second)
	awaitEvent(t, first.events, ws.EventSFULeave, 2*time.Second)

	offer, err := browser.CreateOffer(nil)
	if err != nil {
		t.Fatal(err)
	}
	first.send(t, ws.EventSFUOffer, "", ws.SFUSDOPayload{SDP: offer.SDP, Type: "offer"})
	// Chat from the same socket, so the offer has been dealt with once it lands.
	first.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "done"})
	awaitEvent(t, bob.events, ws.EventChatMessage, 2*time.Second)
	expectMutable(t, second, bob, "alice", true)

	// Joining again from that tab is a new call, and does move it.
	callFrom(t, first)
	awaitEvent(t, second.events, ws.EventSFULeave, 2*time.Second)
}

// A phone changing network opens a new socket while the server still holds the
// old one, and its call carries on meanwhile. It is the same tab, so the call is
// its to control at once, and outlives the old socket.
func TestCallSurvivesItsTabReconnecting(t *testing.T) {
	hub, manager := voiceHub()
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	bob := openTab(t, hub, "room-net", "bob")
	stale := openTab(t, hub, "room-net", "alice")
	browser := callFrom(t, stale)

	room, err := manager.GetRoom("room-net")
	if err != nil {
		t.Fatal(err)
	}
	peer, err := room.GetPeer("alice")
	if err != nil {
		t.Fatal(err)
	}

	// The SFU offers her a new track, into the socket that is no longer read.
	track, err := webrtc.NewTrackLocalStaticRTP(
		webrtc.RTPCodecCapability{MimeType: webrtc.MimeTypeVP8}, "screen.bob", "screen.bob")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := peer.AddTrack(track); err != nil {
		t.Fatal(err)
	}
	peer.Negotiate()
	awaitEvent(t, stale.events, ws.EventSFUOffer, 2*time.Second)

	// Reconnected, she is offered it again, and can answer.
	fresh := connectTab(t, hub, "room-net", "alice", stale.id)
	var offer ws.SFUSDOPayload
	if err := json.Unmarshal(awaitEvent(t, fresh.events, ws.EventSFUOffer, 2*time.Second).Payload, &offer); err != nil {
		t.Fatal(err)
	}
	if err := browser.SetRemoteDescription(webrtc.SessionDescription{SDP: offer.SDP, Type: webrtc.SDPTypeOffer}); err != nil {
		t.Fatalf("apply offer: %v", err)
	}
	answer, err := browser.CreateAnswer(nil)
	if err != nil {
		t.Fatal(err)
	}
	if err := browser.SetLocalDescription(answer); err != nil {
		t.Fatal(err)
	}
	fresh.send(t, ws.EventSFUAnswer, "", ws.SFUSDOPayload{SDP: answer.SDP, Type: "answer"})
	expectMutable(t, fresh, bob, "alice", true)
	if peer.PendingOffer() != nil {
		t.Error("the call is still waiting for an answer to its offer")
	}

	_ = stale.conn.Close()
	awaitEvent(t, bob.events, ws.EventLeaveRoom, 2*time.Second)
	expectMutable(t, fresh, bob, "alice", false)
	if after, err := room.GetPeer("alice"); err != nil || after != peer {
		t.Fatalf("the call was replaced instead of carried on (err %v)", err)
	}
}

func expectCallEnded(t *testing.T, b *tab, want ws.CallEndReason) {
	t.Helper()
	var payload ws.SFULeavePayload
	if err := json.Unmarshal(awaitEvent(t, b.events, ws.EventSFULeave, 2*time.Second).Payload, &payload); err != nil {
		t.Fatal(err)
	}
	if payload.Reason != want {
		t.Fatalf("call ended because %q, want %q", payload.Reason, want)
	}
}

func TestVoiceTakesThePermissionToSpeak(t *testing.T) {
	hub, manager := voiceHub()
	hub.SetRoomService(ownedRoom)
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	guest := openTab(t, hub, "room-mute", "guest")

	_, offer := newBrowserOffer(t)
	guest.send(t, ws.EventSFUOffer, "", offer)
	expectCallEnded(t, guest, ws.CallNotAllowed)
	if room, err := manager.GetRoom("room-mute"); err == nil && room.GetPeerCount() != 0 {
		t.Error("a guest who may not speak got into the call")
	}
}

// Stopping someone from speaking has to work while they are speaking.
func TestLosingThePermissionToSpeakEndsTheCall(t *testing.T) {
	hub, _ := voiceHub()
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	bob := openTab(t, hub, "room-demote", "bob")
	alice := openTab(t, hub, "room-demote", "alice")
	callFrom(t, alice)
	expectMutable(t, alice, bob, "alice", true)

	// A change that leaves her voice alone leaves the call up.
	hub.PermissionsChanged("room-demote", "alice", domain.RoleModerator, domain.DefaultPermissionsForRole(domain.RoleModerator))
	awaitEvent(t, alice.events, ws.EventPermissionsChanged, 2*time.Second)
	expectMutable(t, alice, bob, "alice", false)

	hub.PermissionsChanged("room-demote", "alice", domain.RoleGuest, domain.DefaultPermissionsForRole(domain.RoleGuest))
	expectCallEnded(t, alice, ws.CallNotAllowed)
	var change ws.PermissionsChangedPayload
	if err := json.Unmarshal(awaitEvent(t, alice.events, ws.EventPermissionsChanged, 2*time.Second).Payload, &change); err != nil {
		t.Fatal(err)
	}
	if change.Role != domain.RoleGuest || change.Permissions.CanStreamAudio {
		t.Errorf("alice was told %+v, want that she is a guest who may not speak", change)
	}
	if roster := decodeRoster(t, awaitEvent(t, bob.events, ws.EventSFUPeers, 2*time.Second)); len(roster) != 0 {
		t.Errorf("bob still sees %+v in voice", roster)
	}
	expectNoEvent(t, bob.events, ws.EventPermissionsChanged, 50*time.Millisecond)
}
