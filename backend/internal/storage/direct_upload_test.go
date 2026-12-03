package storage

import (
	"context"
	"errors"
	"io"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"testing"
	"time"
)

func newSignedLocal(t *testing.T) *LocalStorage {
	t.Helper()
	s, err := NewLocalStorage(t.TempDir(), "http://api.test/media/stream")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	s.SetUploadSecret("test-secret-of-at-least-32-characters!")
	return s
}

// uploadParams pulls the signed parameters back out of a direct-upload URL, as the
// handler does from the request.
func uploadParams(t *testing.T, rawURL string) (key string, maxSize, expires int64, sig string) {
	t.Helper()
	u, err := url.Parse(rawURL)
	if err != nil {
		t.Fatalf("parse %q: %v", rawURL, err)
	}
	if !strings.HasSuffix(u.Path, "/upload-direct") {
		t.Fatalf("URL %q does not point at the direct-upload endpoint", rawURL)
	}
	q := u.Query()
	maxSize, _ = strconv.ParseInt(q.Get("max_size"), 10, 64)
	expires, _ = strconv.ParseInt(q.Get("expires"), 10, 64)
	return q.Get("key"), maxSize, expires, q.Get("sig")
}

func TestDirectUpload_SignedURLVerifies(t *testing.T) {
	s := newSignedLocal(t)
	rawURL, err := s.GeneratePresignedURL(context.Background(), "raw/abc.mp4", "video/mp4", 1024)
	if err != nil {
		t.Fatalf("GeneratePresignedURL: %v", err)
	}
	key, maxSize, expires, sig := uploadParams(t, rawURL)
	if key != "raw/abc.mp4" || maxSize != 1024 {
		t.Fatalf("URL carries key=%q max_size=%d, want raw/abc.mp4 and 1024", key, maxSize)
	}
	if err := s.VerifyDirectUpload(key, maxSize, expires, sig, time.Now()); err != nil {
		t.Fatalf("a URL this storage signed must verify: %v", err)
	}
}

func TestDirectUpload_RejectsTamperingAndExpiry(t *testing.T) {
	s := newSignedLocal(t)
	rawURL, err := s.GeneratePresignedURL(context.Background(), "raw/abc.mp4", "video/mp4", 1024)
	if err != nil {
		t.Fatalf("GeneratePresignedURL: %v", err)
	}
	key, maxSize, expires, sig := uploadParams(t, rawURL)
	now := time.Now()

	other := newSignedLocal(t)
	other.SetUploadSecret("a-different-secret-of-32-characters!!")

	cases := []struct {
		name    string
		storage *LocalStorage
		key     string
		maxSize int64
		expires int64
		sig     string
		now     time.Time
	}{
		{"different key", s, "avatars/x.html", maxSize, expires, sig, now},
		{"key escaping the root", s, "../raw/abc.mp4", maxSize, expires, sig, now},
		{"raised size cap", s, key, maxSize * 1024, expires, sig, now},
		{"extended expiry", s, key, maxSize, expires + 3600, sig, now},
		{"expired", s, key, maxSize, expires, sig, time.Unix(expires+1, 0)},
		{"missing signature", s, key, maxSize, expires, "", now},
		{"non-hex signature", s, key, maxSize, expires, "not-hex", now},
		{"signed with another secret", other, key, maxSize, expires, sig, now},
		{"zero size cap", s, key, 0, expires, sig, now},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			err := tc.storage.VerifyDirectUpload(tc.key, tc.maxSize, tc.expires, tc.sig, tc.now)
			if !errors.Is(err, ErrInvalidUploadSignature) {
				t.Fatalf("err = %v, want ErrInvalidUploadSignature", err)
			}
		})
	}
}

func TestDirectUpload_DisabledWithoutSecret(t *testing.T) {
	s, err := NewLocalStorage(t.TempDir(), "http://api.test/media/stream")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	if _, err := s.GeneratePresignedURL(context.Background(), "raw/abc.mp4", "video/mp4", 1024); err == nil {
		t.Fatal("GeneratePresignedURL succeeded without an upload secret; it must refuse")
	}
	if err := s.VerifyDirectUpload("raw/abc.mp4", 1024, time.Now().Add(time.Hour).Unix(), "00", time.Now()); !errors.Is(err, ErrInvalidUploadSignature) {
		t.Fatalf("VerifyDirectUpload err = %v, want ErrInvalidUploadSignature", err)
	}
}

func TestLocalStorage_RefusesKeysOutsideRoot(t *testing.T) {
	parent := t.TempDir()
	root := filepath.Join(parent, "storage")
	s, err := NewLocalStorage(root, "http://api.test/media/stream")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	ctx := context.Background()
	victim := filepath.Join(parent, "victim.txt")
	if err := os.WriteFile(victim, []byte("keep me"), 0o644); err != nil {
		t.Fatal(err)
	}

	for _, key := range []string{"../victim.txt", "raw/../../victim.txt", "", ".."} {
		if _, err := s.SaveFile(ctx, key, strings.NewReader("pwned"), 5, "text/plain"); !errors.Is(err, ErrInvalidKey) {
			t.Errorf("SaveFile(%q) err = %v, want ErrInvalidKey", key, err)
		}
		if _, _, err := s.GetFile(ctx, key); !errors.Is(err, ErrInvalidKey) {
			t.Errorf("GetFile(%q) err = %v, want ErrInvalidKey", key, err)
		}
		if err := s.DeleteFile(ctx, key); !errors.Is(err, ErrInvalidKey) {
			t.Errorf("DeleteFile(%q) err = %v, want ErrInvalidKey", key, err)
		}
	}

	got, err := os.ReadFile(victim)
	if err != nil || string(got) != "keep me" {
		t.Fatalf("file outside the storage root was touched: %q, %v", got, err)
	}
}

func TestLocalStorage_LeadingSlashStaysInsideRoot(t *testing.T) {
	root := t.TempDir()
	s, err := NewLocalStorage(root, "http://api.test/media/stream")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	if _, err := s.SaveFile(context.Background(), "/raw/a.mp4", strings.NewReader("data"), 4, "video/mp4"); err != nil {
		t.Fatalf("SaveFile: %v", err)
	}
	if _, err := os.Stat(filepath.Join(root, "raw", "a.mp4")); err != nil {
		t.Fatalf("object not stored under the root: %v", err)
	}
}

type failingReader struct{}

func (failingReader) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

func TestLocalStorage_FailedWriteLeavesNoObject(t *testing.T) {
	root := t.TempDir()
	s, err := NewLocalStorage(root, "http://api.test/media/stream")
	if err != nil {
		t.Fatalf("NewLocalStorage: %v", err)
	}
	if _, err := s.SaveFile(context.Background(), "raw/partial.mp4", io.MultiReader(strings.NewReader("half"), failingReader{}), 8, "video/mp4"); err == nil {
		t.Fatal("SaveFile succeeded although the reader failed")
	}
	if _, err := os.Stat(filepath.Join(root, "raw", "partial.mp4")); !os.IsNotExist(err) {
		t.Fatalf("a truncated object was left behind (stat err = %v)", err)
	}
}
