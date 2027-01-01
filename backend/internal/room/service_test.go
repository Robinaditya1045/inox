package room_test

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/room"
)

type mockRoomRepository struct {
	rooms   map[string]*domain.Room
	members map[string]*domain.RoomMember // key: roomID + ":" + userID
}

func newMockRoomRepository() *mockRoomRepository {
	return &mockRoomRepository{
		rooms:   make(map[string]*domain.Room),
		members: make(map[string]*domain.RoomMember),
	}
}

func (m *mockRoomRepository) CreateRoomWithOwner(ctx context.Context, r *domain.Room, ownerPerms domain.Permissions) (*domain.RoomMember, error) {
	r.ID = "room-mock-uuid-101"
	r.CreatedAt = time.Now()
	m.rooms[r.ID] = r

	member := &domain.RoomMember{
		RoomID:      r.ID,
		UserID:      r.OwnerID,
		Role:        domain.RoleOwner,
		Permissions: ownerPerms,
		JoinedAt:    time.Now(),
	}
	m.members[r.ID+":"+r.OwnerID] = member
	return member, nil
}

func (m *mockRoomRepository) GetRoomByID(ctx context.Context, roomID string) (*domain.Room, error) {
	r, ok := m.rooms[roomID]
	if !ok {
		return nil, room.ErrRoomNotFound
	}
	return r, nil
}

func (m *mockRoomRepository) GetMember(ctx context.Context, roomID, userID string) (*domain.RoomMember, error) {
	mem, ok := m.members[roomID+":"+userID]
	if !ok {
		return nil, room.ErrMemberNotFound
	}
	return mem, nil
}

func (m *mockRoomRepository) AddMember(ctx context.Context, mem *domain.RoomMember) error {
	m.members[mem.RoomID+":"+mem.UserID] = mem
	return nil
}

func (m *mockRoomRepository) UpdateMemberPermissions(ctx context.Context, roomID, userID string, role domain.Role, p domain.Permissions) (*domain.RoomMember, error) {
	mem, ok := m.members[roomID+":"+userID]
	if !ok {
		return nil, room.ErrMemberNotFound
	}
	mem.Role = role
	mem.Permissions = p
	return mem, nil
}

func (m *mockRoomRepository) RemoveMember(ctx context.Context, roomID, userID string) error {
	key := roomID + ":" + userID
	if _, ok := m.members[key]; !ok {
		return room.ErrMemberNotFound
	}
	delete(m.members, key)
	return nil
}

func (m *mockRoomRepository) ListRooms(ctx context.Context, userID string) ([]*domain.Room, error) {
	return nil, nil
}
func (m *mockRoomRepository) ListRoomMembers(ctx context.Context, roomID string) ([]*domain.RoomMember, error) {
	var list []*domain.RoomMember
	for _, mem := range m.members {
		if mem.RoomID == roomID {
			list = append(list, mem)
		}
	}
	return list, nil
}
func (m *mockRoomRepository) CreateInvitation(ctx context.Context, inv *domain.RoomInvitation) error {
	return nil
}
func (m *mockRoomRepository) GetInvitationByID(ctx context.Context, invID string) (*domain.RoomInvitation, error) {
	return nil, nil
}
func (m *mockRoomRepository) ListPendingInvitationsForUser(ctx context.Context, userID string) ([]*domain.RoomInvitation, error) {
	return nil, nil
}
func (m *mockRoomRepository) UpdateInvitationStatus(ctx context.Context, invID string, status domain.InvitationStatus) error {
	return nil
}
func (m *mockRoomRepository) UpdateRoomMediaURL(ctx context.Context, roomID, mediaURL string) error {
	if r, ok := m.rooms[roomID]; ok {
		r.CurrentMediaURL = mediaURL
	}
	return nil
}

func (m *mockRoomRepository) DeleteRoom(ctx context.Context, roomID string) error {
	delete(m.rooms, roomID)
	return nil
}

func (m *mockRoomRepository) ListAllRooms(ctx context.Context) ([]*domain.Room, error) {
	rooms := make([]*domain.Room, 0, len(m.rooms))
	for _, r := range m.rooms {
		rooms = append(rooms, r)
	}
	return rooms, nil
}

func (m *mockRoomRepository) DeleteRooms(ctx context.Context, roomIDs []string) ([]string, error) {
	deleted := []string{}
	for _, id := range roomIDs {
		if _, ok := m.rooms[id]; ok {
			delete(m.rooms, id)
			deleted = append(deleted, id)
		}
	}
	return deleted, nil
}

func TestRoomCreationAndRBACWorkflow(t *testing.T) {
	ctx := context.Background()
	repo := newMockRoomRepository()
	service := room.NewRoomService(repo, nil, nil)

	ownerID := "user-owner-1"
	viewerID := "user-viewer-2"

	// 1. Create Room
	rm, ownerMem, err := service.CreateRoom(ctx, ownerID, "Friday Movie Night", false)
	if err != nil {
		t.Fatalf("expected successful room creation, got %v", err)
	}
	if !ownerMem.Permissions.CanControlPlayback {
		t.Errorf("expected room owner to have CanControlPlayback = true")
	}

	// 2. Viewer Joins Room
	viewerMem, err := service.JoinRoom(ctx, rm.ID, viewerID)
	if err != nil {
		t.Fatalf("expected successful room join, got %v", err)
	}
	if viewerMem.Permissions.CanControlPlayback {
		t.Errorf("expected standard viewer member to have CanControlPlayback = false by default")
	}

	// 3. Verify Viewer Cannot Pause Video
	perms, err := service.MemberPermissions(ctx, rm.ID, viewerID)
	if err != nil || perms.CanControlPlayback {
		t.Errorf("expected a viewer without playback control, got %+v (err %v)", perms, err)
	}

	// 4. Room Owner Grants Viewer Permission to Control Playback
	customPerms := domain.DefaultPermissionsForRole(domain.RoleMember)
	customPerms.CanControlPlayback = true

	updatedViewer, err := service.AssignRole(ctx, rm.ID, ownerID, viewerID, domain.RoleMember, &customPerms)
	if err != nil {
		t.Fatalf("expected successful role assignment, got %v", err)
	}
	if !updatedViewer.Permissions.CanControlPlayback {
		t.Errorf("expected updated viewer to now have CanControlPlayback = true")
	}

	// 5. Verify Viewer Can Now Control Playback
	perms, err = service.MemberPermissions(ctx, rm.ID, viewerID)
	if err != nil || !perms.CanControlPlayback {
		t.Errorf("expected playback control after the permission update, got %+v (err %v)", perms, err)
	}
	if _, err := service.MemberPermissions(ctx, rm.ID, "stranger"); !errors.Is(err, room.ErrMemberNotFound) {
		t.Errorf("expected ErrMemberNotFound for someone outside the room, got %v", err)
	}

	// 6. Test Privilege Escalation Prevention: Viewer attempts to demote Room Owner
	_, err = service.AssignRole(ctx, rm.ID, viewerID, ownerID, domain.RoleGuest, nil)
	if !errors.Is(err, room.ErrPermissionDenied) {
		t.Errorf("expected ErrPermissionDenied when viewer tries to alter owner, got %v", err)
	}
}

// racingJoinRepository reproduces two joins for the same user landing together:
// the membership check misses (the other request has not inserted yet), then the
// insert collides with the row the other request just wrote.
type racingJoinRepository struct {
	*mockRoomRepository
	winner *domain.RoomMember
}

func (r *racingJoinRepository) AddMember(ctx context.Context, mem *domain.RoomMember) error {
	r.members[mem.RoomID+":"+mem.UserID] = r.winner
	return room.ErrAlreadyMember
}

func TestJoinRoomReturnsExistingMembershipWhenAConcurrentJoinWins(t *testing.T) {
	ctx := context.Background()
	winner := &domain.RoomMember{RoomID: "room-1", UserID: "user-2", Role: domain.RoleMember, JoinedAt: time.Now()}
	repo := &racingJoinRepository{mockRoomRepository: newMockRoomRepository(), winner: winner}
	service := room.NewRoomService(repo, nil, nil)

	got, err := service.JoinRoom(ctx, "room-1", "user-2")
	if err != nil {
		t.Fatalf("losing a join race must not be an error, got %v", err)
	}
	if got != winner {
		t.Fatalf("expected the membership the concurrent join created, got %+v", got)
	}
}

// A member trusted to manage roles must not be able to crown themselves owner:
// the real owner could then no longer kick or demote them.
func TestAssignRoleRefusesOwnerAndUnknownRoles(t *testing.T) {
	ctx := context.Background()
	repo := newMockRoomRepository()
	service := room.NewRoomService(repo, nil, nil)

	ownerID, modID := "user-owner-1", "user-mod-2"
	rm, _, err := service.CreateRoom(ctx, ownerID, "Friday Movie Night", false)
	if err != nil {
		t.Fatalf("create room: %v", err)
	}
	if _, err := service.JoinRoom(ctx, rm.ID, modID); err != nil {
		t.Fatalf("join room: %v", err)
	}
	modPerms := domain.DefaultPermissionsForRole(domain.RoleModerator)
	modPerms.CanManageRoles = true
	if _, err := service.AssignRole(ctx, rm.ID, ownerID, modID, domain.RoleModerator, &modPerms); err != nil {
		t.Fatalf("owner promoting a moderator: %v", err)
	}

	for _, role := range []domain.Role{domain.RoleOwner, "superadmin", ""} {
		if _, err := service.AssignRole(ctx, rm.ID, modID, modID, role, nil); !errors.Is(err, room.ErrInvalidRole) {
			t.Errorf("AssignRole(%q) err = %v, want ErrInvalidRole", role, err)
		}
	}
	mod, err := repo.GetMember(ctx, rm.ID, modID)
	if err != nil {
		t.Fatalf("get member: %v", err)
	}
	if mod.Role != domain.RoleModerator {
		t.Fatalf("moderator's role became %q", mod.Role)
	}

	// The owner can still demote them, which is what being owner has to mean.
	if _, err := service.AssignRole(ctx, rm.ID, ownerID, modID, domain.RoleMember, nil); err != nil {
		t.Fatalf("owner demoting the moderator: %v", err)
	}
}
