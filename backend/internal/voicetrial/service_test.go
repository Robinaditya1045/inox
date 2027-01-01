package voicetrial_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/inox/inox/backend/internal/voicetrial"
)

type storedTrial struct {
	id, userID string
	startedAt  time.Time
	result     json.RawMessage
	recording  []byte
}

// fakeRepository keeps trials in memory, with the table's one-per-start rule.
type fakeRepository struct{ trials []*storedTrial }

func (f *fakeRepository) Others(_ context.Context, userID string, startedAt time.Time) (theirs, all int, err error) {
	for _, t := range f.trials {
		if t.userID == userID && t.startedAt.Equal(startedAt) {
			continue
		}
		all++
		if t.userID == userID {
			theirs++
		}
	}
	return theirs, all, nil
}

func (f *fakeRepository) Save(_ context.Context, userID string, startedAt time.Time, result json.RawMessage) (string, error) {
	for _, t := range f.trials {
		if t.userID == userID && t.startedAt.Equal(startedAt) {
			t.result = result
			return t.id, nil
		}
	}
	t := &storedTrial{id: fmt.Sprintf("trial-%d", len(f.trials)+1), userID: userID, startedAt: startedAt, result: result}
	f.trials = append(f.trials, t)
	return t.id, nil
}

func (f *fakeRepository) NeedsRecording(_ context.Context, id, userID string) (bool, error) {
	for _, t := range f.trials {
		if t.id == id && t.userID == userID {
			return t.recording == nil, nil
		}
	}
	return false, voicetrial.ErrNotFound
}

func (f *fakeRepository) SaveRecording(_ context.Context, id, userID string, wav []byte) error {
	for _, t := range f.trials {
		if t.id == id && t.userID == userID {
			t.recording = wav
			return nil
		}
	}
	return voicetrial.ErrNotFound
}

func newService() (*voicetrial.Service, *fakeRepository) {
	repo := &fakeRepository{}
	return voicetrial.NewService(repo), repo
}

func startedAt(minute int) json.RawMessage {
	return json.RawMessage(fmt.Sprintf(`{"version":1,"startedAt":"2027-01-05T19:%02d:00.000Z","prompts":[]}`, minute))
}

// wav is the smallest thing that starts like a WAV file.
var wav = []byte("RIFF\x24\x00\x00\x00WAVEfmt ")

func TestSave_StoresAResultUnderItsStartTime(t *testing.T) {
	svc, repo := newService()
	id, err := svc.Save(context.Background(), "ana", startedAt(0))
	if err != nil || id == "" {
		t.Fatalf("Save = %q, %v; want an ID", id, err)
	}
	if len(repo.trials) != 1 {
		t.Fatalf("stored %d trials, want 1", len(repo.trials))
	}
	got := repo.trials[0]
	if want := time.Date(2027, 1, 5, 19, 0, 0, 0, time.UTC); got.userID != "ana" || !got.startedAt.Equal(want) {
		t.Errorf("stored for %q at %v, want ana at %v", got.userID, got.startedAt, want)
	}
	if string(got.result) != string(startedAt(0)) {
		t.Errorf("stored %s, want the result as it was sent", got.result)
	}
}

func TestSave_RefusesWhatIsNotAResult(t *testing.T) {
	for name, body := range map[string]string{
		"nothing":             ``,
		"a list":              `[]`,
		"another version":     `{"version":2,"startedAt":"2027-01-05T19:00:00Z"}`,
		"no start":            `{"version":1}`,
		"a start in words":    `{"version":1,"startedAt":"yesterday"}`,
		"something after it":  `{"version":1,"startedAt":"2027-01-05T19:00:00Z"} {}`,
		"larger than allowed": `{"version":1,"startedAt":"2027-01-05T19:00:00Z","x":"` + string(make([]byte, voicetrial.MaxResultBytes)) + `"}`,
	} {
		svc, repo := newService()
		if _, err := svc.Save(context.Background(), "ana", json.RawMessage(body)); !errors.Is(err, voicetrial.ErrInvalid) {
			t.Errorf("%s: error = %v, want ErrInvalid", name, err)
		}
		if len(repo.trials) != 0 {
			t.Errorf("%s: it was stored all the same", name)
		}
	}
}

func TestSave_TheSameTrialSentTwiceIsKeptOnce(t *testing.T) {
	svc, repo := newService()
	first, _ := svc.Save(context.Background(), "ana", startedAt(0))
	second, err := svc.Save(context.Background(), "ana", startedAt(0))
	if err != nil || second != first {
		t.Errorf("second Save = %q, %v; want %q again", second, err, first)
	}
	if len(repo.trials) != 1 {
		t.Errorf("stored %d trials, want 1", len(repo.trials))
	}
}

func TestSave_StopsAtFourPerPersonAndTwentyFourInAll(t *testing.T) {
	svc, repo := newService()
	for i := range voicetrial.MaxPerPerson {
		if _, err := svc.Save(context.Background(), "ana", startedAt(i)); err != nil {
			t.Fatalf("trial %d was refused: %v", i+1, err)
		}
	}
	if _, err := svc.Save(context.Background(), "ana", startedAt(59)); !errors.Is(err, voicetrial.ErrFull) {
		t.Errorf("fifth trial by one person: error = %v, want ErrFull", err)
	}

	for i := len(repo.trials); i < voicetrial.MaxTrials; i++ {
		if _, err := svc.Save(context.Background(), fmt.Sprintf("person-%d", i), startedAt(0)); err != nil {
			t.Fatalf("trial %d was refused: %v", i+1, err)
		}
	}
	if _, err := svc.Save(context.Background(), "someone-new", startedAt(0)); !errors.Is(err, voicetrial.ErrFull) {
		t.Errorf("trial %d: error = %v, want ErrFull", voicetrial.MaxTrials+1, err)
	}
}

func TestSave_ARepeatIsWelcomeEvenWhenFull(t *testing.T) {
	svc, repo := newService()
	for i := range voicetrial.MaxTrials {
		if _, err := svc.Save(context.Background(), fmt.Sprintf("person-%d", i), startedAt(0)); err != nil {
			t.Fatalf("trial %d was refused: %v", i+1, err)
		}
	}
	if id, err := svc.Save(context.Background(), "person-3", startedAt(0)); err != nil || id != repo.trials[3].id {
		t.Errorf("repeat = %q, %v; want %q", id, err, repo.trials[3].id)
	}
}

func TestSaveRecording_KeepsItWithTheTrial(t *testing.T) {
	svc, repo := newService()
	id, _ := svc.Save(context.Background(), "ana", startedAt(0))
	if err := svc.SaveRecording(context.Background(), id, "ana", wav); err != nil {
		t.Fatalf("SaveRecording: %v", err)
	}
	if string(repo.trials[0].recording) != string(wav) {
		t.Errorf("stored %q, want the recording as it was sent", repo.trials[0].recording)
	}
}

func TestSaveRecording_RefusesWhatIsNotWAV(t *testing.T) {
	svc, repo := newService()
	id, _ := svc.Save(context.Background(), "ana", startedAt(0))
	for _, body := range []string{"", "hello", "RIFF\x24\x00\x00\x00WAV", "RIFF\x24\x00\x00\x00AVI LIST"} {
		if err := svc.SaveRecording(context.Background(), id, "ana", []byte(body)); !errors.Is(err, voicetrial.ErrNotWAV) {
			t.Errorf("%q: error = %v, want ErrNotWAV", body, err)
		}
	}
	if repo.trials[0].recording != nil {
		t.Error("something that isn't a recording was stored")
	}
}

func TestSaveRecording_OnlyForYourOwnTrial(t *testing.T) {
	svc, repo := newService()
	id, _ := svc.Save(context.Background(), "ana", startedAt(0))
	if err := svc.SaveRecording(context.Background(), id, "ben", wav); !errors.Is(err, voicetrial.ErrNotFound) {
		t.Errorf("error = %v, want ErrNotFound", err)
	}
	if repo.trials[0].recording != nil {
		t.Error("ben's recording was stored with ana's trial")
	}
}
