import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { WebClient } from "@slack/web-api";
import type { Config } from "./config.js";
import {
  downloadSlackFile,
  listChannelImages,
  type SlackImage,
} from "./slack/files.js";
import { createStorage, type StorageBackend } from "./storage/index.js";

export type SyncProgress = {
  phase: "listing" | "uploading" | "done";
  listed?: number;
  total?: number;
  uploaded?: number;
  skipped?: number;
  failed?: number;
  current?: string;
  error?: string;
};

export type SyncResult = {
  total: number;
  uploaded: number;
  skipped: number;
  failed: number;
  errors: Array<{ file: string; error: string }>;
  storageName: string;
};

export async function syncChannelImages(options: {
  config: Config;
  client: WebClient;
  channelId: string;
  channelName?: string;
  dryRun?: boolean;
  onProgress?: (p: SyncProgress) => void | Promise<void>;
}): Promise<SyncResult> {
  const { config, client, channelId, channelName, dryRun, onProgress } = options;
  const storage = createStorage(config);
  const tmpDir = path.join(".data", "downloads", channelId);

  await onProgress?.({ phase: "listing", listed: 0 });

  const images = await listChannelImages(client, channelId, (listed) => {
    void onProgress?.({ phase: "listing", listed });
  });

  await onProgress?.({
    phase: "uploading",
    total: images.length,
    uploaded: 0,
    skipped: 0,
    failed: 0,
  });

  if (images.length === 0) {
    return {
      total: 0,
      uploaded: 0,
      skipped: 0,
      failed: 0,
      errors: [],
      storageName: storage.name,
    };
  }

  const destinationId = await storage.ensureReady(channelId, channelName);
  await mkdir(tmpDir, { recursive: true });

  let uploaded = 0;
  let skipped = 0;
  let failed = 0;
  const errors: SyncResult["errors"] = [];

  try {
    for (const image of images) {
      await onProgress?.({
        phase: "uploading",
        total: images.length,
        uploaded,
        skipped,
        failed,
        current: image.name,
      });

      try {
        const already = await storage.hasUploaded(image, destinationId);
        if (already) {
          skipped += 1;
          continue;
        }

        if (dryRun) {
          skipped += 1;
          continue;
        }

        const localPath = await downloadSlackFile(
          config.SLACK_BOT_TOKEN,
          image,
          tmpDir,
        );
        const result = await storage.upload(localPath, image, destinationId);
        if (result.skipped) skipped += 1;
        else uploaded += 1;
      } catch (err) {
        failed += 1;
        const message = err instanceof Error ? err.message : String(err);
        errors.push({ file: image.name, error: message });
        await onProgress?.({
          phase: "uploading",
          total: images.length,
          uploaded,
          skipped,
          failed,
          current: image.name,
          error: message,
        });
      }
    }
  } finally {
    await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }

  const result: SyncResult = {
    total: images.length,
    uploaded,
    skipped,
    failed,
    errors,
    storageName: storage.name,
  };

  await onProgress?.({
    phase: "done",
    total: result.total,
    uploaded,
    skipped,
    failed,
  });

  return result;
}

export type { SlackImage, StorageBackend };
