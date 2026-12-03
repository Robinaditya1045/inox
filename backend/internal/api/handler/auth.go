package handler

import (
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/api/respond"
	"github.com/inox/inox/backend/internal/auth"
)

type AuthHandler struct {
	authService auth.AuthService
	avatars     *auth.AvatarService
	isProd      bool
}

func NewAuthHandler(authService auth.AuthService, isProd bool) *AuthHandler {
	return &AuthHandler{
		authService: authService,
		isProd:      isProd,
	}
}

// SetAvatarService enables avatar uploads and removal. Without it only linked
// avatars can be set, and replacing an uploaded one leaves its file behind.
func (h *AuthHandler) SetAvatarService(avatars *auth.AvatarService) {
	h.avatars = avatars
}

type signupRequest struct {
	Username string `json:"username"`
	Email    string `json:"email"`
	Password string `json:"password"`
}

type loginRequest struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// Signup handles user registration and sets an HttpOnly session cookie upon success.
func (h *AuthHandler) Signup(w http.ResponseWriter, r *http.Request) {
	var req signupRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody)).Decode(&req); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request json payload")
		return
	}

	session, err := h.authService.Signup(r.Context(), req.Username, req.Email, req.Password)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidInput) || errors.Is(err, auth.ErrInputTooLong) || errors.Is(err, auth.ErrEmailAlreadyTaken) || strings.Contains(err.Error(), "already") {
			respond.WriteError(w, http.StatusBadRequest, err.Error())
			return
		}
		// Database and hashing errors stay in the log; they describe the server,
		// not anything the caller can fix.
		slog.Error("signup failed", "error", err)
		respond.WriteError(w, http.StatusInternalServerError, "failed to create user account")
		return
	}

	h.setSessionCookie(w, session.ID, session.ExpiresAt)
	respond.WriteJSON(w, http.StatusCreated, session)
}

// Login verifies user credentials and sets an HttpOnly session cookie.
func (h *AuthHandler) Login(w http.ResponseWriter, r *http.Request) {
	var req loginRequest
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody)).Decode(&req); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request json payload")
		return
	}

	session, err := h.authService.Login(r.Context(), req.Email, req.Password)
	if err != nil {
		if errors.Is(err, auth.ErrInvalidCredentials) {
			respond.WriteError(w, http.StatusUnauthorized, err.Error())
			return
		}
		slog.Error("login failed", "error", err)
		respond.WriteError(w, http.StatusInternalServerError, "login failed due to server error")
		return
	}

	h.setSessionCookie(w, session.ID, session.ExpiresAt)
	respond.WriteJSON(w, http.StatusOK, session)
}

// Logout revokes the Redis session and purges the cookie from browser memory.
// It revokes every session the request carries, not just the cookie's: where
// third-party cookies are blocked the client only ever sends its token.
func (h *AuthHandler) Logout(w http.ResponseWriter, r *http.Request) {
	var revokeErr error
	for _, sessionID := range middleware.SessionIDsFromRequest(r) {
		if err := h.authService.Logout(r.Context(), sessionID); err != nil {
			revokeErr = err
		}
	}

	sameSite := http.SameSiteLaxMode
	if h.isProd {
		sameSite = http.SameSiteNoneMode
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "inox_session",
		Value:    "",
		Path:     "/",
		MaxAge:   -1,
		HttpOnly: true,
		Secure:   h.isProd,
		SameSite: sameSite,
	})

	if revokeErr != nil {
		slog.Error("failed to revoke session on logout", "error", revokeErr)
		respond.WriteError(w, http.StatusServiceUnavailable, "failed to end session, try again shortly")
		return
	}

	respond.WriteJSON(w, http.StatusOK, map[string]string{"message": "logged out successfully"})
}

// setSessionCookie applies secure attributes (HttpOnly, Secure, SameSite) to protect session identity.
func (h *AuthHandler) setSessionCookie(w http.ResponseWriter, sessionID string, expiresAt time.Time) {
	sameSite := http.SameSiteLaxMode
	if h.isProd {
		sameSite = http.SameSiteNoneMode
	}

	http.SetCookie(w, &http.Cookie{
		Name:     "inox_session",
		Value:    sessionID,
		Path:     "/",
		Expires:  expiresAt,
		HttpOnly: true,
		Secure:   h.isProd, // true in production (HTTPS), false in local development (HTTP)
		SameSite: sameSite,
	})
}

// Me returns the authenticated user's profile retrieved from the database.
func (h *AuthHandler) Me(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok || session == nil {
		respond.WriteError(w, http.StatusUnauthorized, "session context missing")
		return
	}

	user, err := h.authService.GetProfile(r.Context(), session.UserID)
	if err != nil {
		respond.WriteError(w, http.StatusInternalServerError, "failed to load profile")
		return
	}

	respond.WriteJSON(w, http.StatusOK, userResponse{
		ID:        user.ID,
		Username:  user.Username,
		Email:     user.Email,
		AvatarURL: user.AvatarURL,
		CreatedAt: user.CreatedAt,
	})
}

// userResponse is the wire shape of a user profile. domain.User deliberately
// carries no JSON tags, so it must never be written to a response directly.
type userResponse struct {
	ID        string    `json:"id"`
	Username  string    `json:"username"`
	Email     string    `json:"email"`
	AvatarURL *string   `json:"avatar_url"`
	CreatedAt time.Time `json:"created_at"`
}

// UpdateAvatar points the user's avatar at an image link.
func (h *AuthHandler) UpdateAvatar(w http.ResponseWriter, r *http.Request) {
	var req struct {
		AvatarURL string `json:"avatar_url"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody)).Decode(&req); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request json payload")
		return
	}

	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok || session == nil {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	var err error
	if h.avatars != nil {
		err = h.avatars.SetLink(r.Context(), session.UserID, session.ID, req.AvatarURL)
	} else {
		err = h.authService.UpdateAvatar(r.Context(), session.UserID, req.AvatarURL, session.ID)
	}
	if err != nil {
		if errors.Is(err, auth.ErrInvalidAvatarURL) {
			respond.WriteError(w, http.StatusBadRequest, err.Error())
			return
		}
		respond.WriteError(w, http.StatusInternalServerError, "failed to update avatar")
		return
	}

	respond.WriteJSON(w, http.StatusOK, map[string]string{"message": "avatar updated successfully"})
}

// maxAvatarUpload caps an uploaded avatar. The viewer crops and downscales
// before uploading, so real uploads are a small fraction of this.
const maxAvatarUpload = 5 << 20 // 5 MB

// UploadAvatar replaces the user's avatar with an uploaded image (multipart
// field "file") and responds with its URL.
func (h *AuthHandler) UploadAvatar(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok || session == nil {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if h.avatars == nil {
		respond.WriteError(w, http.StatusServiceUnavailable, "avatar uploads are unavailable")
		return
	}

	r.Body = http.MaxBytesReader(w, r.Body, maxAvatarUpload)
	if err := r.ParseMultipartForm(maxAvatarUpload); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "avatar too large or malformed (5 MB max)")
		return
	}
	file, header, err := r.FormFile("file")
	if err != nil {
		respond.WriteError(w, http.StatusBadRequest, "file parameter missing")
		return
	}
	defer file.Close()

	// Sniffed rather than taken from the part header, which is whatever the
	// client claims and is what the stream proxy will later serve it as.
	sniff := make([]byte, 512)
	n, _ := io.ReadFull(file, sniff)
	contentType := http.DetectContentType(sniff[:n])
	if _, err := file.Seek(0, io.SeekStart); err != nil {
		respond.WriteError(w, http.StatusInternalServerError, "failed to read avatar")
		return
	}

	avatarURL, err := h.avatars.Upload(r.Context(), session.UserID, session.ID, file, header.Size, contentType)
	if err != nil {
		if errors.Is(err, auth.ErrUnsupportedAvatar) {
			respond.WriteError(w, http.StatusUnsupportedMediaType, err.Error())
			return
		}
		slog.Error("failed to upload avatar", "user_id", session.UserID, "error", err)
		respond.WriteError(w, http.StatusInternalServerError, "failed to upload avatar")
		return
	}

	respond.WriteJSON(w, http.StatusOK, map[string]string{"avatar_url": avatarURL})
}

// RemoveAvatar clears the user's avatar, so clients fall back to initials.
func (h *AuthHandler) RemoveAvatar(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok || session == nil {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	if h.avatars == nil {
		respond.WriteError(w, http.StatusServiceUnavailable, "avatar removal is unavailable")
		return
	}

	if err := h.avatars.Remove(r.Context(), session.UserID, session.ID); err != nil {
		respond.WriteError(w, http.StatusInternalServerError, "failed to remove avatar")
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// ForgotPassword handles initiating the password reset flow.
func (h *AuthHandler) ForgotPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Email string `json:"email"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody)).Decode(&req); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request json payload")
		return
	}

	token, err := h.authService.GeneratePasswordResetToken(r.Context(), req.Email)
	if err != nil {
		respond.WriteError(w, http.StatusInternalServerError, "failed to process request")
		return
	}

	resp := map[string]string{
		"message": "If an account exists, a reset token has been generated.",
	}
	// There is no mail delivery yet, so in development the token comes back in
	// the response for the viewer to show. Never in production or staging
	// (config.IsProd, which isProd carries): whoever asked could then reset the
	// password of any address they know, admins included, and an empty token
	// would also reveal which addresses have accounts.
	if !h.isProd {
		resp["token"] = token
	}
	respond.WriteJSON(w, http.StatusOK, resp)
}

// ResetPassword handles completing the password reset flow.
func (h *AuthHandler) ResetPassword(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Token    string `json:"token"`
		Password string `json:"password"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxJSONBody)).Decode(&req); err != nil {
		respond.WriteError(w, http.StatusBadRequest, "invalid request json payload")
		return
	}

	if err := h.authService.ResetPasswordWithToken(r.Context(), req.Token, req.Password); err != nil {
		if errors.Is(err, auth.ErrInvalidInput) {
			respond.WriteError(w, http.StatusBadRequest, err.Error())
			return
		}
		respond.WriteError(w, http.StatusBadRequest, "invalid or expired token")
		return
	}

	respond.WriteJSON(w, http.StatusOK, map[string]string{"message": "password reset successfully"})
}
