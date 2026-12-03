package storage

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

// DirectUploadTTL is how long a direct-upload URL can be started with, matching the
// lifetime of a MinIO presigned PUT. It bounds when the upload must begin, not how
// long a large file may take to arrive.
const DirectUploadTTL = time.Hour

var (
	// ErrInvalidKey rejects a storage key that is empty, absolute or climbs out of
	// the storage root with "..".
	ErrInvalidKey = errors.New("invalid storage key")
	// ErrInvalidUploadSignature covers forged, tampered and expired direct-upload
	// URLs alike; the uploader has no use for the distinction.
	ErrInvalidUploadSignature = errors.New("invalid or expired upload signature")
)

// DirectUploadVerifier is implemented by storage whose presigned upload URLs point
// back at this server (PUT /media/stream/upload-direct) instead of at an object
// store. Only LocalStorage does: a MinIO presigned URL goes straight to MinIO, so
// with MinIO configured the server accepts no direct uploads at all.
type DirectUploadVerifier interface {
	VerifyDirectUpload(key string, maxSize, expires int64, signature string, now time.Time) error
}

// validKey validates a storage key and strips the leading slash some callers carry.
// Keys reach storage from URLs and request parameters, so one naming a path outside
// the storage root must be refused before it is joined onto the base directory.
func validKey(key string) (string, error) {
	key = strings.TrimPrefix(key, "/")
	if !filepath.IsLocal(key) {
		return "", fmt.Errorf("%w: %q", ErrInvalidKey, key)
	}
	return key, nil
}

// SetUploadSecret enables direct uploads, authenticated by URLs signed with a key
// derived from secret. Until it is called, GeneratePresignedURL fails and every
// direct upload is refused.
func (s *LocalStorage) SetUploadSecret(secret string) {
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte("inox/local-direct-upload/v1"))
	s.uploadKey = mac.Sum(nil)
}

func (s *LocalStorage) signUpload(key string, maxSize, expires int64) string {
	mac := hmac.New(sha256.New, s.uploadKey)
	fmt.Fprintf(mac, "%s\n%d\n%d", key, maxSize, expires)
	return hex.EncodeToString(mac.Sum(nil))
}

// GeneratePresignedURL returns a URL on this server's direct-upload endpoint for one
// upload of key, capped at maxSizeBytes and valid for DirectUploadTTL. The key, cap
// and expiry are all covered by the signature, so none can be altered by the
// uploader.
func (s *LocalStorage) GeneratePresignedURL(_ context.Context, key string, _ string, maxSizeBytes int64) (string, error) {
	if len(s.uploadKey) == 0 {
		return "", errors.New("direct uploads are disabled: no upload secret configured")
	}
	key, err := validKey(key)
	if err != nil {
		return "", err
	}
	expires := time.Now().Add(DirectUploadTTL).Unix()
	q := url.Values{}
	q.Set("key", key)
	q.Set("max_size", strconv.FormatInt(maxSizeBytes, 10))
	q.Set("expires", strconv.FormatInt(expires, 10))
	q.Set("sig", s.signUpload(key, maxSizeBytes, expires))
	return fmt.Sprintf("%s/upload-direct?%s", s.publicURL, q.Encode()), nil
}

// VerifyDirectUpload checks a direct-upload request against the signature its URL
// carries.
func (s *LocalStorage) VerifyDirectUpload(key string, maxSize, expires int64, signature string, now time.Time) error {
	if len(s.uploadKey) == 0 || maxSize <= 0 || now.Unix() > expires {
		return ErrInvalidUploadSignature
	}
	got, err := hex.DecodeString(signature)
	if err != nil {
		return ErrInvalidUploadSignature
	}
	want, _ := hex.DecodeString(s.signUpload(key, maxSize, expires))
	if !hmac.Equal(got, want) {
		return ErrInvalidUploadSignature
	}
	return nil
}
