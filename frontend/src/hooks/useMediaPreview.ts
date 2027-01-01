import { useEffect, useState } from "react";
import { apiClient } from "../api/client";
import type { MediaAsset } from "../types/media";
import type { WSQueue } from "../types/ws";
import {
  describeMedia,
  isWellKnownMedia,
  type MediaPreview,
} from "../utils/roomActivity";

/**
 * Names what a room is playing. Rooms only know their media by URL, so the
 * title comes from the play queue, from a well-known default, or from the
 * library, which is only fetched when neither of those can say. Null until
 * there is something truthful to show.
 */
export function useMediaPreview(
  url: string | undefined,
  queue: WSQueue | null | undefined,
): MediaPreview | null {
  const [library, setLibrary] = useState<MediaAsset[] | null>(null);

  const queued = url
    ? queue?.items.find((item) => item.media_url === url)
    : undefined;
  const needsLibrary = !!url && !queued && !isWellKnownMedia(url);

  useEffect(() => {
    if (!needsLibrary) return;
    let isCurrent = true;
    apiClient
      .get<MediaAsset[]>("/media", { params: { limit: 100, offset: 0 } })
      .then((assets) => isCurrent && setLibrary(assets ?? []))
      // Without the library a pasted link is still named after its file.
      .catch(() => isCurrent && setLibrary([]));
    return () => {
      isCurrent = false;
    };
  }, [needsLibrary, url]);

  if (!url) return null;
  if (queued) {
    return {
      title: queued.title,
      thumbnailUrl: queued.thumbnail_url,
      isLive: false,
      durationSeconds: queued.duration_seconds,
    };
  }
  if (needsLibrary && !library) return null;
  return describeMedia(url, library ?? []);
}
