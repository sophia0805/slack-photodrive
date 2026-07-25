import type { Config } from "../config.js";
import { GoogleDriveStorage } from "./google-drive.js";
import { GooglePhotosStorage } from "./google-photos.js";
import type { StorageBackend } from "./types.js";

export function createStorage(config: Config): StorageBackend {
  if (config.STORAGE_BACKEND === "photos") {
    return new GooglePhotosStorage(config);
  }
  return new GoogleDriveStorage(config);
}

export type { StorageBackend, UploadResult } from "./types.js";
