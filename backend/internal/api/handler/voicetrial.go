package handler

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"time"

	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/api/respond"
	"github.com/inox/inox/backend/internal/voicetrial"
)

const (
	// maxRecordingsAtOnce bounds how many recordings are held in memory. Friends
	// finish a trial together, so the rest wait their turn rather than fail.
	maxRecordingsAtOnce = 3
	// recordingUploadTimeout frees a place held by an upload that has stalled.
	recordingUploadTimeout = 10 * time.Minute
)

// VoiceTrialHandler takes in voice trial results and recordings. It is temporary,
// and there is deliberately nothing here that hands one out.
type VoiceTrialHandler struct {
	service    *voicetrial.Service
	recordings chan struct{}
}

func NewVoiceTrialHandler(service *voicetrial.Service) *VoiceTrialHandler {
	return &VoiceTrialHandler{service: service, recordings: make(chan struct{}, maxRecordingsAtOnce)}
}

// Save stores the signed-in person's result and answers with its ID.
func (h *VoiceTrialHandler) Save(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}
	result, err := io.ReadAll(http.MaxBytesReader(w, r.Body, voicetrial.MaxResultBytes))
	if err != nil {
		h.writeError(w, err)
		return
	}
	id, err := h.service.Save(r.Context(), session.UserID, result)
	if err != nil {
		h.writeError(w, err)
		return
	}
	respond.WriteJSON(w, http.StatusCreated, map[string]string{"id": id})
}

// SaveRecording stores the WAV file in the request's body with the signed-in
// person's own trial.
func (h *VoiceTrialHandler) SaveRecording(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return
	}

	select {
	case h.recordings <- struct{}{}:
		defer func() { <-h.recordings }()
	case <-r.Context().Done():
		return
	}
	// Not every ResponseWriter can do this; without it only the place is held longer.
	_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(recordingUploadTimeout))

	wav, err := io.ReadAll(http.MaxBytesReader(w, r.Body, voicetrial.MaxRecordingBytes))
	if err != nil {
		h.writeError(w, err)
		return
	}
	if err := h.service.SaveRecording(r.Context(), r.PathValue("id"), session.UserID, wav); err != nil {
		h.writeError(w, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (h *VoiceTrialHandler) writeError(w http.ResponseWriter, err error) {
	var tooLarge *http.MaxBytesError
	switch {
	case errors.As(err, &tooLarge):
		respond.WriteError(w, http.StatusRequestEntityTooLarge, "that is more than the voice trial takes")
	case errors.Is(err, voicetrial.ErrInvalid), errors.Is(err, voicetrial.ErrNotWAV):
		respond.WriteError(w, http.StatusBadRequest, err.Error())
	case errors.Is(err, voicetrial.ErrFull):
		respond.WriteError(w, http.StatusConflict, err.Error())
	case errors.Is(err, voicetrial.ErrNotFound):
		respond.WriteError(w, http.StatusNotFound, err.Error())
	default:
		slog.Error("voice trial could not be stored", "error", err)
		respond.WriteError(w, http.StatusInternalServerError, "failed to store the voice trial")
	}
}
