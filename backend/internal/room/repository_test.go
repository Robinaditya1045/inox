package room_test

import (
	"context"
	"testing"

	"github.com/inox/inox/backend/internal/database/testdb"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/room"
)

func TestGameRoomsStayOutOfTheLobby(t *testing.T) {
	db := testdb.New(t)
	repo := room.NewRoomRepository(db)
	ctx := context.Background()
	robin, asha := testdb.User(t, db, "robin"), testdb.User(t, db, "asha")

	create := func(name string, kind domain.RoomKind) *domain.Room {
		t.Helper()
		r := &domain.Room{Name: name, OwnerID: robin, Kind: kind}
		if _, err := repo.CreateRoomWithOwner(ctx, r, domain.DefaultPermissionsForRole(domain.RoleOwner)); err != nil {
			t.Fatal(err)
		}
		return r
	}
	film := create("Friday film", "")
	table := create("Friday poker", domain.RoomKindGame)

	for id, want := range map[string]domain.RoomKind{film.ID: domain.RoomKindWatch, table.ID: domain.RoomKindGame} {
		if got, err := repo.GetRoomByID(ctx, id); err != nil || got.Kind != want {
			t.Errorf("room is %+v, %v, want kind %q", got, err, want)
		}
	}
	for _, user := range []string{robin, asha} {
		rooms, err := repo.ListRooms(ctx, user)
		if err != nil || len(rooms) != 1 || rooms[0].ID != film.ID || rooms[0].Kind != domain.RoomKindWatch {
			t.Errorf("the lobby lists %+v, %v", rooms, err)
		}
	}
	all, err := repo.ListAllRooms(ctx)
	if err != nil || len(all) != 2 || all[0].Kind != domain.RoomKindGame {
		t.Errorf("an administrator sees %+v, %v", all, err)
	}

	for _, r := range []*domain.Room{film, table} {
		inv := &domain.RoomInvitation{RoomID: r.ID, InviterID: robin, InviteeID: asha, Status: domain.InvitationStatusPending}
		if err := repo.CreateInvitation(ctx, inv); err != nil {
			t.Fatal(err)
		}
		want := domain.RoomKindWatch
		if r == table {
			want = domain.RoomKindGame
		}
		if got, err := repo.GetInvitationByID(ctx, inv.ID); err != nil || got.RoomKind != want {
			t.Errorf("invitation is %+v, %v, want kind %q", got, err, want)
		}
	}
	invs, err := repo.ListPendingInvitationsForUser(ctx, asha)
	if err != nil || len(invs) != 2 || invs[0].RoomKind != domain.RoomKindGame || invs[1].RoomKind != domain.RoomKindWatch {
		t.Errorf("pending invitations are %+v, %v", invs, err)
	}
}
