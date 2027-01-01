package ws_test

import (
	"context"
	"encoding/json"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/room"
	"github.com/inox/inox/backend/internal/ws"
)

// rolesRoomService is a room whose members have the default permissions of the role
// given here, or of a member.
type rolesRoomService struct {
	room.RoomService
	roles map[string]domain.Role
}

func (s rolesRoomService) GetRoomAndMember(_ context.Context, roomID, userID string) (*domain.Room, *domain.RoomMember, error) {
	return &domain.Room{ID: roomID}, &domain.RoomMember{RoomID: roomID, UserID: userID}, nil
}

func (s rolesRoomService) GetRoomByID(_ context.Context, roomID string) (*domain.Room, error) {
	return &domain.Room{ID: roomID, CurrentMediaURL: "https://cdn.test/film.mp4"}, nil
}

func (s rolesRoomService) UpdateRoomMediaURL(context.Context, string, string) error { return nil }

func (s rolesRoomService) MemberPermissions(_ context.Context, _, userID string) (domain.Permissions, error) {
	role, ok := s.roles[userID]
	if !ok {
		role = domain.RoleMember
	}
	permissions := domain.DefaultPermissionsForRole(role)
	if userID == "silenced" {
		permissions.CanSendMessages = false
	}
	return permissions, nil
}

var ownedRoom = rolesRoomService{roles: map[string]domain.Role{"owner": domain.RoleOwner, "guest": domain.RoleGuest}}

// expectNextIsChat fails unless the very next event is the chat message sent
// after everything that should have been refused. Events from one connection are
// handled in order, so nothing sent before it can still be on its way.
func expectNextIsChat(t *testing.T, ch <-chan []byte) {
	t.Helper()
	evt := readEventWithin(t, ch, 2*time.Second)
	if evt.Type != ws.EventChatMessage {
		t.Fatalf("got %s %s, want it refused and only the chat message relayed", evt.Type, evt.Payload)
	}
}

func TestOnlyMembersWithPlaybackControlCanDriveTheRoom(t *testing.T) {
	hub := ws.NewHub()
	hub.SetRoomService(ownedRoom)
	go hub.Run()
	defer hub.Shutdown()

	owner := openTab(t, hub, "room-perm", "owner")
	viewer := openTab(t, hub, "room-perm", "viewer")
	awaitPresence(t, owner.events, "owner", "viewer")

	viewer.send(t, ws.EventPlay, "", ws.VideoControlPayload{MediaTimeSeconds: 99})
	viewer.send(t, ws.EventPause, "", ws.VideoControlPayload{MediaTimeSeconds: 99})
	viewer.send(t, ws.EventSeek, "", ws.VideoControlPayload{MediaTimeSeconds: 99})
	viewer.send(t, ws.EventSetRate, "", ws.VideoControlPayload{MediaTimeSeconds: 99, PlaybackRate: 2})
	viewer.send(t, ws.EventChangeMedia, "", ws.VideoControlPayload{MediaURL: "https://cdn.test/other.mp4"})
	viewer.send(t, ws.EventQueueSet, "", ws.QueueSetPayload{Queue: threeFilms})
	viewer.send(t, ws.EventQueueAdvance, "", ws.QueueAdvancePayload{})
	viewer.send(t, ws.EventQueueClear, "", struct{}{})
	viewer.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "hello"})
	expectNextIsChat(t, owner.events)

	// The viewer's own player acted on each of those, so each is answered with
	// where the room really is.
	var sync ws.VideoControlPayload
	if err := json.Unmarshal(awaitEvent(t, viewer.events, ws.EventSyncPlayback, 2*time.Second).Payload, &sync); err != nil {
		t.Fatal(err)
	}
	if sync.MediaURL != "https://cdn.test/film.mp4" || sync.IsPlaying || sync.MediaTimeSeconds != 0 || sync.FirstIn {
		t.Fatalf("a refused viewer was told the room is at %+v", sync)
	}

	late := lateJoinerSync(t, hub, "room-perm", "late")
	if late.MediaURL != "https://cdn.test/film.mp4" || late.IsPlaying || late.MediaTimeSeconds != 0 || late.Queue != nil {
		t.Fatalf("a viewer without the permission changed the room to %+v", late)
	}

	owner.send(t, ws.EventPlay, "", ws.VideoControlPayload{MediaTimeSeconds: 12})
	awaitEvent(t, viewer.events, ws.EventPlay, 2*time.Second)
}

// Everything the hub says to a room it also acts on, so a member able to send
// these could empty the room, throw someone out, or take over what it plays
// without any permission at all.
func TestMembersCannotSendTheServersOwnEvents(t *testing.T) {
	hub := ws.NewHub()
	hub.SetRoomService(ownedRoom)
	go hub.Run()
	defer hub.Shutdown()

	owner := openTab(t, hub, "room-forge", "owner")
	viewer := openTab(t, hub, "room-forge", "viewer")
	awaitPresence(t, owner.events, "owner", "viewer")

	for _, typ := range []ws.EventType{
		ws.EventRoomClosed, ws.EventRemovedFromRoom, ws.EventSyncPlayback, ws.EventQueueState,
		ws.EventLiveLeader, ws.EventLiveStatus, ws.EventPresence, ws.EventSFUPeers,
		ws.EventJoinRoom, ws.EventLeaveRoom, ws.EventError, ws.EventPermissionsChanged, "MADE_UP",
	} {
		viewer.send(t, typ, "owner", map[string]any{"media_url": "https://cdn.test/other.mp4", "leader_id": "viewer"})
	}
	viewer.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "hello"})
	expectNextIsChat(t, owner.events)
}

// The viewer switches between the film and the live controls on this, and only
// the server can tell a live channel's address from any other playlist's.
func TestChangeMediaSaysWhetherTheNewMediaIsLive(t *testing.T) {
	hub := ws.NewHub()
	hub.SetLiveEdgeSource(&fakeEdgeSource{edge: 500})
	go hub.Run()
	defer hub.Shutdown()

	alice := joinRoom(t, hub, "room-kind", "alice")
	bob := joinRoom(t, hub, "room-kind", "bob")

	kindAfter := func(payload ws.VideoControlPayload) string {
		t.Helper()
		send(hub, alice, ws.EventChangeMedia, payload)
		var got ws.VideoControlPayload
		evt := awaitEvent(t, bob.Send, ws.EventChangeMedia, 2*time.Second)
		if err := json.Unmarshal(evt.Payload, &got); err != nil {
			t.Fatalf("decode CHANGE_MEDIA: %v", err)
		}
		if got.MediaURL != payload.MediaURL {
			t.Fatalf("media url = %q, want %q", got.MediaURL, payload.MediaURL)
		}
		return got.Kind
	}

	if kind := kindAfter(ws.VideoControlPayload{MediaURL: liveMediaURL}); kind != string(domain.MediaKindLive) {
		t.Errorf("switching to a live channel said kind %q, want live", kind)
	}
	// What the sender claims does not count.
	if kind := kindAfter(ws.VideoControlPayload{MediaURL: "https://cdn.test/film.mp4", Kind: "live"}); kind != string(domain.MediaKindVOD) {
		t.Errorf("switching to a film said kind %q, want vod", kind)
	}
}

func TestChatTakesThePermissionToSendMessages(t *testing.T) {
	hub := ws.NewHub()
	hub.SetRoomService(ownedRoom)
	go hub.Run()
	defer hub.Shutdown()

	owner := openTab(t, hub, "room-chat", "owner")
	silenced := openTab(t, hub, "room-chat", "silenced")
	awaitPresence(t, owner.events, "owner", "silenced")

	silenced.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "let me in"})
	// They are told, since the message has already left their input box.
	var refusal ws.ErrorPayload
	if err := json.Unmarshal(awaitEvent(t, silenced.events, ws.EventError, 2*time.Second).Payload, &refusal); err != nil {
		t.Fatal(err)
	}
	if refusal.Refused != ws.EventChatMessage {
		t.Errorf("refused %q, want CHAT_MESSAGE", refusal.Refused)
	}

	owner.send(t, ws.EventChatMessage, "", ws.ChatPayload{Message: "hello"})
	evt := readEventWithin(t, owner.events, 2*time.Second)
	if evt.Type != ws.EventChatMessage || evt.SenderID != "owner" {
		t.Fatalf("the first thing the room heard was %s from %s, want only the owner's message", evt.Type, evt.SenderID)
	}
}
