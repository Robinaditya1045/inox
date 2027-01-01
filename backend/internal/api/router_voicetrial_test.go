package api

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/inox/inox/backend/internal/api/handler"
	"github.com/inox/inox/backend/internal/auth"
)

const voiceTrialPath = "/api/v1/voice-trials"
const voiceTrialRecordingPath = voiceTrialPath + "/7d1c6f4e-8c1a-4a55-9a43-2b1f0f2b9e10/recording"

func voiceTrialStatus(method, path string) int {
	router := NewRouter(nil, auth.NewAuthService(nil, nil), nil, nil, nil, nil, nil,
		nil, nil, nil, nil, nil, handler.NewVoiceTrialHandler(nil, ""), nil, nil)
	rec := httptest.NewRecorder()
	router.ServeHTTP(rec, httptest.NewRequest(method, path, nil))
	return rec.Code
}

func TestRouter_VoiceTrialRoutesRequireAuth(t *testing.T) {
	for _, tc := range []struct{ method, path string }{
		{"GET", voiceTrialPath + "/access"},
		{"POST", voiceTrialPath},
		{"PUT", voiceTrialRecordingPath},
	} {
		if code := voiceTrialStatus(tc.method, tc.path); code != http.StatusUnauthorized {
			t.Errorf("%s %s: status = %d, want 401", tc.method, tc.path, code)
		}
	}
}

// The recordings are people's voices. They are read in the database, never over the web.
func TestRouter_VoiceTrialsCannotBeReadBack(t *testing.T) {
	for _, path := range []string{voiceTrialPath, voiceTrialRecordingPath} {
		if code := voiceTrialStatus("GET", path); code != http.StatusMethodNotAllowed {
			t.Errorf("GET %s: status = %d, want 405", path, code)
		}
	}
}
