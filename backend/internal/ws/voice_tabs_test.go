package ws_test

import (
	"encoding/json"
	"testing"
	"time"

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

func voiceHub(t *testing.T) (*ws.Hub, *sfu.Manager) {
	t.Helper()
	hub := ws.NewHub()
	manager := sfu.NewManager()
	hub.SetSFUManager(manager)
	go hub.Run()
	t.Cleanup(hub.Shutdown)
	return hub, manager
}

func TestVoiceWorksWithTheRoomOpenInOtherTabs(t *testing.T) {
	hub, _ := voiceHub(t)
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
	hub, _ := voiceHub(t)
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
	hub, _ := voiceHub(t)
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
	hub, manager := voiceHub(t)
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
