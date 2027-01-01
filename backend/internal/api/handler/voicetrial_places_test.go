package handler_test

import (
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"testing/synctest"
	"time"

	"github.com/inox/inox/backend/internal/api/handler"
	"github.com/inox/inox/backend/internal/api/middleware"
	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/voicetrial"
)

func TestVoiceTrial_StrangersCannotHoldUpARecording(t *testing.T) {
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(&fakeVoiceTrials{}), "ana, stranger")
	mux := http.NewServeMux()
	mux.HandleFunc("PUT /{id}", func(w http.ResponseWriter, r *http.Request) {
		session := &domain.Session{UserID: r.Header.Get("X-Who"), Username: r.Header.Get("X-Who")}
		h.SaveRecording(w, r.WithContext(middleware.WithSessionContext(r.Context(), session)))
	})
	srv := httptest.NewServer(mux)
	// Three uploads of somebody else's trial that start and then say nothing more.
	for range 3 {
		c, err := net.Dial("tcp", srv.Listener.Addr().String())
		if err != nil {
			t.Fatal(err)
		}
		defer c.Close()
		fmt.Fprint(c, "PUT /trial-1 HTTP/1.1\r\nHost: x\r\nX-Who: stranger\r\nContent-Length: 47000000\r\n\r\nRIFF")
	}
	time.Sleep(100 * time.Millisecond)

	req, _ := http.NewRequest("PUT", srv.URL+"/trial-1", strings.NewReader("RIFF\x24\x00\x00\x00WAVEfmt "))
	req.Header.Set("X-Who", "ana") // whose trial it is
	res, err := (&http.Client{Timeout: 2 * time.Second}).Do(req)
	if err != nil {
		t.Fatalf("her recording was held up: %v", err)
	}
	if res.StatusCode != http.StatusNoContent {
		t.Errorf("status = %d, want 204", res.StatusCode)
	}
}

// Over HTTP/1.1, Chrome reports "Failed to fetch" when the answer comes any sooner.
func TestVoiceTrial_ReadsARepeatedRecordingToItsEnd(t *testing.T) {
	h := handler.NewVoiceTrialHandler(voicetrial.NewService(&fakeVoiceTrials{recording: []byte("stored")}), "ana")
	body := strings.NewReader("RIFF\x24\x00\x00\x00WAVEfmt ")
	r := httptest.NewRequest("PUT", "/", body)
	r.SetPathValue("id", "trial-1")
	w := httptest.NewRecorder()
	h.SaveRecording(w, r.WithContext(middleware.WithSessionContext(r.Context(), &domain.Session{UserID: "ana", Username: "ana"})))
	if w.Code != http.StatusNoContent || body.Len() != 0 {
		t.Errorf("status = %d with %d bytes unread, want 204 and none", w.Code, body.Len())
	}
}

// Friends finish together, so a fourth recording waits. Not for ever, though: after a while
// it is refused, and the page offers to try again.
func TestVoiceTrial_AFourthRecordingDoesNotWaitForEver(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		h := handler.NewVoiceTrialHandler(voicetrial.NewService(&fakeVoiceTrials{}), "ana")
		send := func(body io.Reader) int {
			r := httptest.NewRequest("PUT", "/", body)
			r.SetPathValue("id", "trial-1")
			w := httptest.NewRecorder()
			h.SaveRecording(w, r.WithContext(middleware.WithSessionContext(r.Context(), &domain.Session{UserID: "ana", Username: "ana"})))
			return w.Code
		}
		for range 3 {
			body, silent := io.Pipe()
			defer silent.Close()
			go send(body)
		}
		synctest.Wait()
		if code := send(strings.NewReader("RIFF\x24\x00\x00\x00WAVEfmt ")); code != http.StatusServiceUnavailable {
			t.Errorf("status = %d, want 503", code)
		}
	})
}
