import { createWriteStream } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";
import type { WebClient } from "@slack/web-api";

const IMAGE_MIMES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/heic",
  "image/heif",
  "image/bmp",
  "image/tiff",
]);

export type SlackImage = {
  id: string;
  name: string;
  mimeType: string;
  urlPrivateDownload: string;
  created: number;
  user?: string;
  size?: number;
};

type SlackFileLike = {
  id?: string;
  name?: string | null;
  mimetype?: string;
  filetype?: string;
  url_private_download?: string;
  created?: number;
  user?: string;
  size?: number;
};

export function isImageFile(file: SlackFileLike): boolean {
  if (!file.id || !file.url_private_download) return false;
  if (file.mimetype && IMAGE_MIMES.has(file.mimetype.toLowerCase())) return true;
  if (file.filetype) {
    const ft = file.filetype.toLowerCase();
    return ["jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "tiff", "tif"].includes(ft);
  }
  return false;
}

export async function listChannelImages(
  client: WebClient,
  channelId: string,
  onProgress?: (count: number) => void,
): Promise<SlackImage[]> {
  const images: SlackImage[] = [];
  let page = 1;
  let pages = 1;

  do {
    const res = await client.files.list({
      channel: channelId,
      types: "images",
      count: 100,
      page,
    });

    for (const file of res.files ?? []) {
      if (!isImageFile(file)) continue;
      images.push({
        id: file.id!,
        name: file.name || `${file.id}.${file.filetype || "jpg"}`,
        mimeType: file.mimetype || "image/jpeg",
        urlPrivateDownload: file.url_private_download!,
        created: file.created ?? 0,
        user: file.user,
        size: file.size,
      });
    }

    onProgress?.(images.length);
    pages = res.paging?.pages ?? page;
    page += 1;
  } while (page <= pages);

  images.sort((a, b) => a.created - b.created);
  return images;
}

export async function downloadSlackFile(
  token: string,
  image: SlackImage,
  destDir: string,
): Promise<string> {
  await mkdir(destDir, { recursive: true });
  const safeName = image.name.replace(/[^\w.\-()+ ]+/g, "_");
  const filename = `${image.id}_${safeName}`;
  const destPath = path.join(destDir, filename);

  const res = await fetch(image.urlPrivateDownload, {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok || !res.body) {
    throw new Error(
      `Failed to download ${image.name}: ${res.status} ${res.statusText}`,
    );
  }

  const nodeStream = Readable.fromWeb(
    res.body as import("stream/web").ReadableStream,
  );
  await pipeline(nodeStream, createWriteStream(destPath));
  return destPath;
}
