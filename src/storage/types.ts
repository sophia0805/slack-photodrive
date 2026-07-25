import type { SlackImage } from "../slack/files.js";

export type UploadResult = {
  skipped: boolean;
  remoteId: string;
  url?: string;
};

export interface StorageBackend {
  readonly name: string;
  ensureReady(channelId: string, channelName?: string): Promise<string>;
  hasUploaded(image: SlackImage, destinationId: string): Promise<boolean>;
  upload(
    localPath: string,
    image: SlackImage,
    destinationId: string,
  ): Promise<UploadResult>;
}
