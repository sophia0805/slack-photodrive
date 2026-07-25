import { readFile } from "node:fs/promises";
import type { Config } from "../config.js";
import type { SlackImage } from "../slack/files.js";
import { createOAuth2Client } from "./google-auth.js";
import type { StorageBackend, UploadResult } from "./types.js";

type PhotosAlbum = { id?: string; title?: string };

/**
 * Google Photos backend (REST — photoslibrary is not in googleapis).
 * Uploads land in the library and in an app-created album.
 */
export class GooglePhotosStorage implements StorageBackend {
  readonly name = "Google Photos";
  private auth;
  private albumId: string | null = null;
  private uploadedIds = new Set<string>();

  constructor(private config: Config) {
    this.auth = createOAuth2Client(config);
  }

  private async accessToken(): Promise<string> {
    const token = await this.auth.getAccessToken();
    if (!token.token) throw new Error("Failed to get Google access token");
    return token.token;
  }

  private async photosFetch(
    path: string,
    init: RequestInit = {},
  ): Promise<Response> {
    const token = await this.accessToken();
    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${token}`);
    if (init.body && !headers.has("Content-Type")) {
      headers.set("Content-Type", "application/json");
    }
    return fetch(`https://photoslibrary.googleapis.com/v1${path}`, {
      ...init,
      headers,
    });
  }

  async ensureReady(_channelId: string, channelName?: string): Promise<string> {
    if (this.albumId) return this.albumId;

    const title = channelName
      ? `${this.config.GOOGLE_PHOTOS_ALBUM_TITLE} — ${channelName}`
      : this.config.GOOGLE_PHOTOS_ALBUM_TITLE;

    const album = await this.findOrCreateAlbum(title);
    this.albumId = album.id!;
    await this.warmUploadedCache();
    return this.albumId;
  }

  async hasUploaded(image: SlackImage, _destinationId: string): Promise<boolean> {
    return this.uploadedIds.has(image.id);
  }

  async upload(
    localPath: string,
    image: SlackImage,
    albumId: string,
  ): Promise<UploadResult> {
    if (await this.hasUploaded(image, albumId)) {
      return { skipped: true, remoteId: image.id };
    }

    const token = await this.accessToken();
    const bytes = await readFile(localPath);

    const uploadRes = await fetch(
      "https://photoslibrary.googleapis.com/v1/uploads",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/octet-stream",
          "X-Goog-Upload-Protocol": "raw",
          "X-Goog-Upload-Content-Type": image.mimeType,
          "X-Goog-Upload-File-Name": image.name,
        },
        body: bytes,
      },
    );

    if (!uploadRes.ok) {
      const body = await uploadRes.text();
      throw new Error(`Photos upload failed: ${uploadRes.status} ${body}`);
    }

    const uploadToken = await uploadRes.text();

    const createRes = await this.photosFetch("/mediaItems:batchCreate", {
      method: "POST",
      body: JSON.stringify({
        albumId,
        newMediaItems: [
          {
            description: `slack-file-id:${image.id}`,
            simpleMediaItem: {
              fileName: image.name,
              uploadToken,
            },
          },
        ],
      }),
    });

    if (!createRes.ok) {
      const body = await createRes.text();
      throw new Error(`Photos batchCreate failed: ${createRes.status} ${body}`);
    }

    const data = (await createRes.json()) as {
      newMediaItemResults?: Array<{
        mediaItem?: { id?: string; productUrl?: string };
        status?: { message?: string; code?: number };
      }>;
    };

    const result = data.newMediaItemResults?.[0];
    if (result?.status?.code && result.status.code !== 0) {
      throw new Error(
        `Photos create error: ${result.status.message ?? "unknown"}`,
      );
    }

    const mediaId = result?.mediaItem?.id ?? image.id;
    this.uploadedIds.add(image.id);

    return {
      skipped: false,
      remoteId: mediaId,
      url: result?.mediaItem?.productUrl,
    };
  }

  private async findOrCreateAlbum(title: string): Promise<PhotosAlbum> {
    let pageToken: string | undefined;
    do {
      const qs = new URLSearchParams({ pageSize: "50" });
      if (pageToken) qs.set("pageToken", pageToken);
      const res = await this.photosFetch(`/albums?${qs}`);
      if (!res.ok) {
        throw new Error(`List albums failed: ${res.status} ${await res.text()}`);
      }
      const data = (await res.json()) as {
        albums?: PhotosAlbum[];
        nextPageToken?: string;
      };
      const match = data.albums?.find((a) => a.title === title);
      if (match?.id) return match;
      pageToken = data.nextPageToken;
    } while (pageToken);

    const created = await this.photosFetch("/albums", {
      method: "POST",
      body: JSON.stringify({ album: { title } }),
    });
    if (!created.ok) {
      throw new Error(
        `Create album failed: ${created.status} ${await created.text()}`,
      );
    }
    return (await created.json()) as PhotosAlbum;
  }

  private async warmUploadedCache(): Promise<void> {
    if (!this.albumId) return;
    let pageToken: string | undefined;

    do {
      const res = await this.photosFetch("/mediaItems:search", {
        method: "POST",
        body: JSON.stringify({
          albumId: this.albumId,
          pageSize: 100,
          pageToken,
        }),
      });

      if (!res.ok) break;
      const data = (await res.json()) as {
        mediaItems?: Array<{ description?: string }>;
        nextPageToken?: string;
      };

      for (const item of data.mediaItems ?? []) {
        const m = item.description?.match(/slack-file-id:([A-Z0-9]+)/i);
        if (m) this.uploadedIds.add(m[1]);
      }
      pageToken = data.nextPageToken;
    } while (pageToken);
  }
}
