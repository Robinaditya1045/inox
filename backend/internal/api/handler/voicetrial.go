package handler

import (
	"errors"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"time"

	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/api/respond"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/voicetrial"
)

const (
	// maxRecordingsAtOnce bounds how many recordings are held in memory. Friends
	// finish a trial together, so the rest wait their turn rather than fail.
	maxRecordingsAtOnce = 3
	// recordingWait is how long they wait before being asked to try again.
	recordingWait = 3 * time.Minute
	// recordingUploadTimeout frees a place held by an upload that has stalled.
	recordingUploadTimeout = 10 * time.Minute
)

// VoiceTrialHandler takes in voice trial results and recordings. It is temporary,
// and there is deliberately nothing here that hands one out.
type VoiceTrialHandler struct {
	service *voicetrial.Service
	// people is who may take part, by username in lower case. Anybody can sign up, and
	// the disk these land on is small.
	people     map[string]bool
	recordings chan struct{}
}

// NewVoiceTrialHandler takes results from the people listed, who are usernames with
// commas between them. An empty list is nobody.
func NewVoiceTrialHandler(service *voicetrial.Service, people string) *VoiceTrialHandler {
	h := &VoiceTrialHandler{
		service:    service,
		people:     map[string]bool{},
		recordings: make(chan struct{}, maxRecordingsAtOnce),
	}
	for _, name := range strings.Split(people, ",") {
		if name = strings.ToLower(strings.TrimSpace(name)); name != "" {
			h.people[name] = true
		}
	}
	return h
}

// Access says whether the signed-in person may take part, so that the page can tell
// them before they have talked for a quarter of an hour.
func (h *VoiceTrialHandler) Access(w http.ResponseWriter, r *http.Request) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	respond.WriteJSON(w, http.StatusOK, map[string]bool{"allowed": ok && h.takes(session)})
}

func (h *VoiceTrialHandler) takes(session *domain.Session) bool {
	return h.people[strings.ToLower(session.Username)]
}

// participant is the signed-in person, if they may take part. Otherwise it has answered.
func (h *VoiceTrialHandler) participant(w http.ResponseWriter, r *http.Request) (*domain.Session, bool) {
	session, ok := middleware.GetSessionFromContext(r.Context())
	if !ok {
		respond.WriteError(w, http.StatusUnauthorized, "unauthorized")
		return nil, false
	}
	if !h.takes(session) {
		respond.WriteError(w, http.StatusForbidden, "the voice trial is only for the people invited to it")
		return nil, false
	}
	return session, true
}

// Save stores the signed-in person's result and answers with its ID.
func (h *VoiceTrialHandler) Save(w http.ResponseWriter, r *http.Request) {
	session, ok := h.participant(w, r)
	if !ok {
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
	session, ok := h.participant(w, r)
	if !ok {
		return
	}

	// Before taking a place, or somebody else's trial could hold one.
	needed, err := h.service.NeedsRecording(r.Context(), r.PathValue("id"), session.UserID)
	if err != nil {
		h.writeError(w, err)
		return
	}
	body := http.MaxBytesReader(w, r.Body, voicetrial.MaxRecordingBytes)
	limitReading := func() {
		// Not every ResponseWriter can do this; without it only the place is held longer.
		_ = http.NewResponseController(w).SetReadDeadline(time.Now().Add(recordingUploadTimeout))
	}
	if !needed { // sent again after a lost answer
		// Over HTTP/1.1 a browser takes an answer that comes before it has sent
		// everything for a failure, and the person would try again for ever.
		limitReading()
		_, _ = io.Copy(io.Discard, body)
		w.WriteHeader(http.StatusNoContent)
		return
	}

	select {
	case h.recordings <- struct{}{}:
		defer func() { <-h.recordings }()
	case <-time.After(recordingWait):
		respond.WriteError(w, http.StatusServiceUnavailable, "other recordings are still coming in, try again in a moment")
		return
	}
	limitReading()

	wav, err := io.ReadAll(body)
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
