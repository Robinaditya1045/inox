package handler_test

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/api/handler"
	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/voicetrial"
)

// fakeVoiceTrials stands in for the table. It belongs to one person, ana.
type fakeVoiceTrials struct {
	savedFor  string
	recording []byte
	others    int
}

func (f *fakeVoiceTrials) Others(context.Context, string, time.Time) (int, int, error) {
	return f.others, f.others, nil
}

func (f *fakeVoiceTrials) Save(_ context.Context, userID string, _ time.Time, _ json.RawMessage) (string, error) {
	f.savedFor = userID
	return "trial-1", nil
}

func (f *fakeVoiceTrials) NeedsRecording(_ context.Context, id, userID string) (bool, error) {
	if id != "trial-1" || userID != "ana" {
		return false, voicetrial.ErrNotFound
	}
	return f.recording == nil, nil
}

func (f *fakeVoiceTrials) SaveRecording(_ context.Context, id, userID string, wav []byte) error {
	if id != "trial-1" || userID != "ana" {
		return voicetrial.ErrNotFound
	}
	f.recording = wav
	return nil
}

const trialResult = `{"version":1,"startedAt":"2027-01-05T19:00:00.000Z","prompts":[]}`

func sendTrial(h http.HandlerFunc, method, path, id, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.SetPathValue("id", id)
	req = req.WithContext(middleware.WithSessionContext(req.Context(), &domain.Session{UserID: "ana", Username: "ana"}))
	rec := httptest.NewRecorder()
	h(rec, req)
	return rec
}

func TestVoiceTrial_KeepsAResultForWhoeverIsSignedIn(t *testing.T) {
	repo := &fakeVoiceTrials{}
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(repo), "ana")

	rec := sendTrial(h.Save, "POST", "/api/v1/voice-trials", "", trialResult)
	if rec.Code != http.StatusCreated {
		t.Fatalf("status = %d, want 201: %s", rec.Code, rec.Body)
	}
	var answer struct {
		ID string `json:"id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &answer); err != nil || answer.ID != "trial-1" {
		t.Errorf("answer = %s, want the trial's ID", rec.Body)
	}
	if repo.savedFor != "ana" {
		t.Errorf("stored for %q, want the signed-in user", repo.savedFor)
	}
}

func TestVoiceTrial_KeepsTheRecording(t *testing.T) {
	repo := &fakeVoiceTrials{}
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(repo), "ana")
	wav := "RIFF\x24\x00\x00\x00WAVEfmt "

	rec := sendTrial(h.SaveRecording, "PUT", "/api/v1/voice-trials/trial-1/recording", "trial-1", wav)
	if rec.Code != http.StatusNoContent {
		t.Fatalf("status = %d, want 204: %s", rec.Code, rec.Body)
	}
	if !bytes.Equal(repo.recording, []byte(wav)) {
		t.Errorf("stored %q, want the recording as it was sent", repo.recording)
	}
}

func TestVoiceTrial_AnswersEachRefusalWithItsOwnStatus(t *testing.T) {
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(&fakeVoiceTrials{}), "ana")
	full := handler.NewVoiceTrialHandler(voicetrial.NewService(&fakeVoiceTrials{others: voicetrial.MaxTrials}), "ana")
	wav := "RIFF\x24\x00\x00\x00WAVEfmt "

	for name, tc := range map[string]struct {
		rec  *httptest.ResponseRecorder
		want int
	}{
		"not a result":    {sendTrial(h.Save, "POST", "/", "", `{}`), http.StatusBadRequest},
		"no room left":    {sendTrial(full.Save, "POST", "/", "", trialResult), http.StatusConflict},
		"not a recording": {sendTrial(h.SaveRecording, "PUT", "/", "trial-1", "hello"), http.StatusBadRequest},
		"not their trial": {sendTrial(h.SaveRecording, "PUT", "/", "trial-2", wav), http.StatusNotFound},
	} {
		if tc.rec.Code != tc.want {
			t.Errorf("%s: status = %d, want %d: %s", name, tc.rec.Code, tc.want, tc.rec.Body)
		}
	}
}

func TestVoiceTrial_RefusesAnOversizedBody(t *testing.T) {
	repo := &fakeVoiceTrials{}
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(repo), "ana")

	tooMuch := strings.Repeat(" ", voicetrial.MaxResultBytes) + trialResult
	if rec := sendTrial(h.Save, "POST", "/", "", tooMuch); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("result: status = %d, want 413", rec.Code)
	}
	tooLong := "RIFF\x24\x00\x00\x00WAVE" + strings.Repeat("\x00", voicetrial.MaxRecordingBytes)
	if rec := sendTrial(h.SaveRecording, "PUT", "/", "trial-1", tooLong); rec.Code != http.StatusRequestEntityTooLarge {
		t.Errorf("recording: status = %d, want 413", rec.Code)
	}
	if repo.savedFor != "" || repo.recording != nil {
		t.Error("something oversized was stored")
	}
}

func TestVoiceTrial_IsOnlyForTheListedPeople(t *testing.T) {
	wav := "RIFF\x24\x00\x00\x00WAVEfmt "
	for people, allowed := range map[string]bool{"": false, "ben": false, "anastasia, ben": false, "ben, Ana ,": true} {
		repo := &fakeVoiceTrials{}
		h := handler.NewVoiceTrialHandler(voicetrial.NewService(repo), people)

		access := sendTrial(h.Access, "GET", "/", "", "")
		if want := fmt.Sprintf(`{"allowed":%v}`, allowed); strings.TrimSpace(access.Body.String()) != want {
			t.Errorf("%q: access = %s, want %s", people, access.Body, want)
		}
		if allowed {
			continue
		}
		if rec := sendTrial(h.Save, "POST", "/", "", trialResult); rec.Code != http.StatusForbidden {
			t.Errorf("%q: result: status = %d, want 403", people, rec.Code)
		}
		if rec := sendTrial(h.SaveRecording, "PUT", "/", "trial-1", wav); rec.Code != http.StatusForbidden {
			t.Errorf("%q: recording: status = %d, want 403", people, rec.Code)
		}
		if repo.savedFor != "" || repo.recording != nil {
			t.Errorf("%q: stored something from somebody who isn't listed", people)
		}
	}
}
