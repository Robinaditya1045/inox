package media

import (
	"context"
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
}

func (r *deleteRepo) GetAssetByID(context.Context, string) (*domain.MediaAsset, error) {
	return r.asset, nil
}
func (r *deleteRepo) ListCaptions(context.Context, string) ([]*domain.MediaCaption, error) {
	return []*domain.MediaCaption{{StorageKey: "captions/a1/en-1.vtt"}}, nil
}
func (r *deleteRepo) DeleteAsset(context.Context, string) error { return nil }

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
		name  string
		asset domain.MediaAsset
		want  []string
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
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			asset := tc.asset
			store := &deleteStorage{}
			svc := &mediaService{repo: &deleteRepo{asset: &asset}, storage: store}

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
