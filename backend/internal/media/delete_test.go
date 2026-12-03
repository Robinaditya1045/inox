package media

import (
	"context"
	"errors"
	"reflect"
	"sort"
	"testing"

	"github.com/inox/inox/backend/internal/domain"
	"github.com/inox/inox/backend/internal/storage"
)

// deleteRepo answers the lookups DeleteMedia makes; anything else panics on the
// nil embedded interface.
type deleteRepo struct {
	Repository
	asset *domain.MediaAsset
	// What FindAssetIDByMediaURL answers once the asset is gone: another asset
	// still using the same object, or a failed lookup.
	stillUsedBy string
	lookupErr   error
}

func (r *deleteRepo) GetAssetByID(context.Context, string) (*domain.MediaAsset, error) {
	return r.asset, nil
}
func (r *deleteRepo) ListCaptions(context.Context, string) ([]*domain.MediaCaption, error) {
	return []*domain.MediaCaption{{StorageKey: "captions/a1/en-1.vtt"}}, nil
}
func (r *deleteRepo) DeleteAsset(context.Context, string) error { return nil }
func (r *deleteRepo) FindAssetIDByMediaURL(context.Context, string, string) (string, error) {
	return r.stillUsedBy, r.lookupErr
}

type deleteStorage struct {
	storage.Service
	deleted []string
}

func (s *deleteStorage) DeleteFile(_ context.Context, key string) error {
	s.deleted = append(s.deleted, key)
	return nil
}

func TestDeleteMediaRemovesWhatTheAssetStored(t *testing.T) {
	cases := []struct {
		name        string
		asset       domain.MediaAsset
		stillUsedBy string
		lookupErr   error
		want        []string
	}{
		{
			name: "upload with a captured poster",
			asset: domain.MediaAsset{
				ID:           "a1",
				SourceURL:    "http://localhost:9000/inox-media/raw/4f1c.mp4",
				ThumbnailURL: "http://localhost:9000/inox-media/thumbs/a1-1234abcd.jpg",
			},
			want: []string{"captions/a1/en-1.vtt", "raw/4f1c.mp4", "thumbs/a1-1234abcd.jpg"},
		},
		{
			name: "external link with a linked poster",
			asset: domain.MediaAsset{
				ID:           "a1",
				SourceURL:    "https://videos.example.com/films/movie.mp4",
				ThumbnailURL: "https://images.example.com/poster.jpg",
			},
			want: []string{"captions/a1/en-1.vtt"},
		},
		{
			name: "poster belonging to another asset",
			asset: domain.MediaAsset{
				ID:           "a1",
				SourceURL:    "http://localhost:9000/inox-media/raw/4f1c.mp4",
				ThumbnailURL: "http://localhost:9000/inox-media/thumbs/a2-1234abcd.jpg",
			},
			want: []string{"captions/a1/en-1.vtt", "raw/4f1c.mp4"},
		},
		{
			// An external link registered to an upload's own file: deleting the
			// link must not take the upload's original with it.
			name: "original another asset still plays",
			asset: domain.MediaAsset{
				ID:        "a1",
				SourceURL: "https://api.example.com/media/stream/raw/4f1c.mp4",
			},
			stillUsedBy: "a2",
			want:        []string{"captions/a1/en-1.vtt"},
		},
		{
			name: "original kept when the reference check fails",
			asset: domain.MediaAsset{
				ID:        "a1",
				SourceURL: "http://localhost:9000/inox-media/raw/4f1c.mp4",
			},
			lookupErr: errors.New("database unavailable"),
			want:      []string{"captions/a1/en-1.vtt"},
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			asset := tc.asset
			store := &deleteStorage{}
			repo := &deleteRepo{asset: &asset, stillUsedBy: tc.stillUsedBy, lookupErr: tc.lookupErr}
			svc := &mediaService{repo: repo, storage: store}

			if err := svc.DeleteMedia(context.Background(), asset.ID); err != nil {
				t.Fatalf("DeleteMedia: %v", err)
			}
			sort.Strings(store.deleted)
			if !reflect.DeepEqual(store.deleted, tc.want) {
				t.Fatalf("deleted %v, want %v", store.deleted, tc.want)
			}
		})
	}
}
