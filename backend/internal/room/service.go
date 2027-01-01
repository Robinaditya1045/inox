package room

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/inox/inox/backend/internal/auth"
	"github.com/inox/inox/backend/internal/domain"
)

var (
	ErrInvalidRoomName  = errors.New("room name must be between 3 and 100 characters")
	ErrPermissionDenied = errors.New("you do not have permission to perform this action")
	ErrCannotAlterOwner = errors.New("cannot demote, modify permissions, or kick the room owner")
	// ErrInvalidRole rejects assigning a role that does not exist, or "owner": a room
	// has exactly one owner, set when it is created.
	ErrInvalidRole = errors.New("role must be moderator, member or guest")
)

// RoomService defines the business logic contract for room management and RBAC governance.
type RoomService interface {
	CreateRoom(ctx context.Context, ownerID, name string, isPrivate bool) (*domain.Room, *domain.RoomMember, error)
	JoinRoom(ctx context.Context, roomID, userID string) (*domain.RoomMember, error)
	GetRoomAndMember(ctx context.Context, roomID, userID string) (*domain.Room, *domain.RoomMember, error)
	AssignRole(ctx context.Context, roomID, requesterID, targetUserID string, newRole domain.Role, customPerms *domain.Permissions) (*domain.RoomMember, error)
	KickMember(ctx context.Context, roomID, requesterID, targetUserID string) error
	MemberPermissions(ctx context.Context, roomID, userID string) (domain.Permissions, error)
	ListRooms(ctx context.Context, userID string) ([]*domain.Room, error)
	InviteUserByUsername(ctx context.Context, roomID, inviterID, inviteeUsername string) (*domain.RoomInvitation, error)
	ListUserPendingInvitations(ctx context.Context, userID string) ([]*domain.RoomInvitation, error)
	RespondToInvitation(ctx context.Context, invID, userID string, accept bool) (*domain.Room, *domain.RoomMember, error)
	GetRoomByID(ctx context.Context, roomID string) (*domain.Room, error)
	UpdateRoomMediaURL(ctx context.Context, roomID, mediaURL string) error
	DeleteRoom(ctx context.Context, roomID, requesterID string) error
	// ListAllRooms and DeleteRoomsAsAdmin back the admin portal; the caller is
	// responsible for checking the requester is an administrator.
	ListAllRooms(ctx context.Context) ([]*domain.Room, error)
	DeleteRoomsAsAdmin(ctx context.Context, roomIDs []string) ([]string, error)
	LeaveRoom(ctx context.Context, roomID, userID string) error
}

type roomService struct {
	repo      RoomRepository
	userRepo  auth.UserRepository
	stateRepo StateRepository
}

func NewRoomService(repo RoomRepository, userRepo auth.UserRepository, stateRepo StateRepository) RoomService {
	return &roomService{repo: repo, userRepo: userRepo, stateRepo: stateRepo}
}

// CleanRoomName trims a room's name and checks its length.
func CleanRoomName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if len(name) < 3 || len(name) > 100 {
		return "", ErrInvalidRoomName
	}
	return name, nil
}

// CreateRoom validates input and atomically creates a room with the creator as RoleOwner.
func (s *roomService) CreateRoom(ctx context.Context, ownerID, name string, isPrivate bool) (*domain.Room, *domain.RoomMember, error) {
	name, err := CleanRoomName(name)
	if err != nil {
		return nil, nil, err
	}

	room := &domain.Room{
		Name:      name,
		OwnerID:   ownerID,
		IsPrivate: isPrivate,
	}

	ownerPerms := domain.DefaultPermissionsForRole(domain.RoleOwner)

	member, err := s.repo.CreateRoomWithOwner(ctx, room, ownerPerms)
	if err != nil {
		return nil, nil, fmt.Errorf("service failed to create room: %w", err)
	}

	return room, member, nil
}

// JoinRoom adds a user to a room as a RoleMember if they are not already joined.
func (s *roomService) JoinRoom(ctx context.Context, roomID, userID string) (*domain.RoomMember, error) {
	// Check if already joined
	existing, err := s.repo.GetMember(ctx, roomID, userID)
	if err == nil && existing != nil {
		return existing, nil // Already in room, return existing membership
	}
	if !errors.Is(err, ErrMemberNotFound) {
		return nil, fmt.Errorf("failed checking existing membership: %w", err)
	}

	member := &domain.RoomMember{
		RoomID:      roomID,
		UserID:      userID,
		Role:        domain.RoleMember,
		Permissions: domain.DefaultPermissionsForRole(domain.RoleMember),
	}

	member, err = s.addMemberOrGetExisting(ctx, member)
	if err != nil {
		return nil, fmt.Errorf("service failed to join room: %w", err)
	}
	return member, nil
}

// addMemberOrGetExisting inserts a membership, and if a concurrent request got
// there first returns that one instead of failing. The membership check before
// the insert cannot rule this out on its own: two joins for the same user (a
// double click, two tabs, React StrictMode running an effect twice) can both pass
// the check before either inserts, and the loser used to surface as a 500.
func (s *roomService) addMemberOrGetExisting(ctx context.Context, m *domain.RoomMember) (*domain.RoomMember, error) {
	err := s.repo.AddMember(ctx, m)
	if err == nil {
		return m, nil
	}
	if errors.Is(err, ErrAlreadyMember) {
		return s.repo.GetMember(ctx, m.RoomID, m.UserID)
	}
	return nil, err
}

// GetRoomAndMember retrieves the workspace details along with the requester's permission matrix.
func (s *roomService) GetRoomAndMember(ctx context.Context, roomID, userID string) (*domain.Room, *domain.RoomMember, error) {
	room, err := s.repo.GetRoomByID(ctx, roomID)
	if err != nil {
		return nil, nil, err
	}

	member, err := s.repo.GetMember(ctx, roomID, userID)
	if err != nil {
		return nil, nil, err
	}

	return room, member, nil
}

// AssignRole allows room owners or authorized role managers to update a participant's role and explicit capability flags.
func (s *roomService) AssignRole(ctx context.Context, roomID, requesterID, targetUserID string, newRole domain.Role, customPerms *domain.Permissions) (*domain.RoomMember, error) {
	// Without this, anyone holding CanManageRoles could make themselves "owner",
	// after which the real owner can no longer kick or demote them.
	switch newRole {
	case domain.RoleModerator, domain.RoleMember, domain.RoleGuest:
	default:
		return nil, ErrInvalidRole
	}

	// 1. Verify requester has CanManageRoles permission
	requester, err := s.repo.GetMember(ctx, roomID, requesterID)
	if err != nil {
		return nil, fmt.Errorf("failed verifying requester role: %w", err)
	}
	if !requester.Permissions.CanManageRoles {
		return nil, ErrPermissionDenied
	}

	// 2. Fetch target participant
	target, err := s.repo.GetMember(ctx, roomID, targetUserID)
	if err != nil {
		return nil, fmt.Errorf("failed verifying target member: %w", err)
	}

	// 3. Prevent modifying the Room Owner!
	if target.Role == domain.RoleOwner {
		return nil, ErrCannotAlterOwner
	}

	// 4. Calculate new permissions
	var perms domain.Permissions
	if customPerms != nil {
		perms = *customPerms
	} else {
		perms = domain.DefaultPermissionsForRole(newRole)
	}

	updated, err := s.repo.UpdateMemberPermissions(ctx, roomID, targetUserID, newRole, perms)
	if err != nil {
		return nil, fmt.Errorf("failed to update member role: %w", err)
	}

	return updated, nil
}

// KickMember removes a participant after verifying the requester holds CanKickUsers permission.
func (s *roomService) KickMember(ctx context.Context, roomID, requesterID, targetUserID string) error {
	requester, err := s.repo.GetMember(ctx, roomID, requesterID)
	if err != nil {
		return err
	}
	if !requester.Permissions.CanKickUsers {
		return ErrPermissionDenied
	}

	target, err := s.repo.GetMember(ctx, roomID, targetUserID)
	if err != nil {
		return err
	}
	if target.Role == domain.RoleOwner {
		return ErrCannotAlterOwner
	}

	if err := s.repo.RemoveMember(ctx, roomID, targetUserID); err != nil {
		return err
	}

	if s.stateRepo != nil {
		_ = s.stateRepo.InvalidateMemberVerification(ctx, roomID, targetUserID)
	}
	return nil
}

// MemberPermissions reports what a member may do in a room right now.
func (s *roomService) MemberPermissions(ctx context.Context, roomID, userID string) (domain.Permissions, error) {
	member, err := s.repo.GetMember(ctx, roomID, userID)
	if err != nil {
		return domain.Permissions{}, err
	}
	return member.Permissions, nil
}

// ListRooms retrieves all public rooms and private rooms where the user is an owner or member.
func (s *roomService) ListRooms(ctx context.Context, userID string) ([]*domain.Room, error) {
	return s.repo.ListRooms(ctx, userID)
}

// InviteUserByUsername invites a user by username into a room.
func (s *roomService) InviteUserByUsername(ctx context.Context, roomID, inviterID, inviteeUsername string) (*domain.RoomInvitation, error) {
	// 1. Verify inviter is a member and has permission to invite users
	_, inviterMember, err := s.GetRoomAndMember(ctx, roomID, inviterID)
	if err != nil {
		return nil, err
	}
	if !inviterMember.Permissions.CanInviteUsers {
		return nil, ErrPermissionDenied
	}

	// 2. Look up invitee by username
	if s.userRepo == nil {
		return nil, errors.New("user repository not initialized")
	}
	invitee, err := s.userRepo.GetByUsername(ctx, strings.TrimSpace(inviteeUsername))
	if err != nil {
		return nil, errors.New("user not found with that username")
	}

	if invitee.ID == inviterID {
		return nil, errors.New("cannot invite yourself")
	}

	// 3. Check if invitee is already a member of the room
	_, err = s.repo.GetMember(ctx, roomID, invitee.ID)
	if err == nil {
		return nil, errors.New("user is already a member of this room")
	}

	// 4. Create invitation
	inv := &domain.RoomInvitation{
		RoomID:    roomID,
		InviterID: inviterID,
		InviteeID: invitee.ID,
		Status:    domain.InvitationStatusPending,
	}
	if err := s.repo.CreateInvitation(ctx, inv); err != nil {
		return nil, err
	}

	// Fetch full invitation details (with usernames and room name)
	return s.repo.GetInvitationByID(ctx, inv.ID)
}

// ListUserPendingInvitations lists all pending invitations for a specific user.
func (s *roomService) ListUserPendingInvitations(ctx context.Context, userID string) ([]*domain.RoomInvitation, error) {
	return s.repo.ListPendingInvitationsForUser(ctx, userID)
}

// RespondToInvitation handles accepting or declining an invitation.
func (s *roomService) RespondToInvitation(ctx context.Context, invID, userID string, accept bool) (*domain.Room, *domain.RoomMember, error) {
	inv, err := s.repo.GetInvitationByID(ctx, invID)
	if err != nil {
		return nil, nil, err
	}
	if inv.InviteeID != userID {
		return nil, nil, errors.New("unauthorized: invitation belongs to another user")
	}
	if inv.Status != domain.InvitationStatusPending {
		return nil, nil, errors.New("invitation is no longer pending")
	}

	if !accept {
		if err := s.repo.UpdateInvitationStatus(ctx, invID, domain.InvitationStatusDeclined); err != nil {
			return nil, nil, err
		}
		return nil, nil, nil
	}

	// Accept invitation
	if err := s.repo.UpdateInvitationStatus(ctx, invID, domain.InvitationStatusAccepted); err != nil {
		return nil, nil, err
	}

	// Check if already a member just in case
	rm, member, err := s.GetRoomAndMember(ctx, inv.RoomID, userID)
	if err == nil {
		return rm, member, nil
	}

	// Add user to room as member
	newMember := &domain.RoomMember{
		RoomID:      inv.RoomID,
		UserID:      userID,
		Role:        domain.RoleMember,
		Permissions: domain.DefaultPermissionsForRole(domain.RoleMember),
	}
	newMember, err = s.addMemberOrGetExisting(ctx, newMember)
	if err != nil {
		return nil, nil, err
	}

	roomObj, err := s.repo.GetRoomByID(ctx, inv.RoomID)
	if err != nil {
		return nil, nil, err
	}
	return roomObj, newMember, nil
}

func (s *roomService) UpdateRoomMediaURL(ctx context.Context, roomID, mediaURL string) error {
	return s.repo.UpdateRoomMediaURL(ctx, roomID, mediaURL)
}

func (s *roomService) GetRoomByID(ctx context.Context, roomID string) (*domain.Room, error) {
	return s.repo.GetRoomByID(ctx, roomID)
}

func (s *roomService) DeleteRoom(ctx context.Context, roomID, requesterID string) error {
	room, err := s.repo.GetRoomByID(ctx, roomID)
	if err != nil {
		return err
	}
	if room.OwnerID != requesterID {
		return ErrPermissionDenied
	}
	members := s.membersOf(ctx, []string{roomID})
	if err := s.repo.DeleteRoom(ctx, roomID); err != nil {
		return err
	}
	s.forgetRooms(ctx, []string{roomID}, members)
	return nil
}

func (s *roomService) ListAllRooms(ctx context.Context) ([]*domain.Room, error) {
	return s.repo.ListAllRooms(ctx)
}

// DeleteRoomsAsAdmin deletes rooms whoever owns them, public or private, and
// returns the IDs that were actually deleted (unknown IDs are skipped).
func (s *roomService) DeleteRoomsAsAdmin(ctx context.Context, roomIDs []string) ([]string, error) {
	members := s.membersOf(ctx, roomIDs)
	deleted, err := s.repo.DeleteRooms(ctx, roomIDs)
	if err != nil {
		return nil, err
	}
	s.forgetRooms(ctx, deleted, members)
	return deleted, nil
}

// membersOf collects who belongs to each room before it is deleted, since the
// cascade takes the membership rows with it. Best effort: a room whose members
// cannot be read is still deleted, and its cached verifications expire on their own.
func (s *roomService) membersOf(ctx context.Context, roomIDs []string) map[string][]*domain.RoomMember {
	if s.stateRepo == nil {
		return nil
	}
	out := make(map[string][]*domain.RoomMember, len(roomIDs))
	for _, id := range roomIDs {
		if members, err := s.repo.ListRoomMembers(ctx, id); err == nil {
			out[id] = members
		}
	}
	return out
}

// forgetRooms drops what Redis remembers about deleted rooms: their playback
// state, and the cached membership checks that would otherwise keep relaying
// events from people still connected to them.
func (s *roomService) forgetRooms(ctx context.Context, roomIDs []string, members map[string][]*domain.RoomMember) {
	if s.stateRepo == nil {
		return
	}
	for _, id := range roomIDs {
		_ = s.stateRepo.ClearPlaybackState(ctx, id)
		for _, m := range members[id] {
			_ = s.stateRepo.InvalidateMemberVerification(ctx, id, m.UserID)
		}
	}
}

func (s *roomService) LeaveRoom(ctx context.Context, roomID, userID string) error {
	member, err := s.repo.GetMember(ctx, roomID, userID)
	if err != nil {
		return err
	}
	if member.Role == domain.RoleOwner {
		return ErrCannotAlterOwner
	}
	if err := s.repo.RemoveMember(ctx, roomID, userID); err != nil {
		return err
	}
	if s.stateRepo != nil {
		_ = s.stateRepo.InvalidateMemberVerification(ctx, roomID, userID)
	}
	return nil
}
