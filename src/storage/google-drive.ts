import { createReadStream } from "node:fs";
import { google } from "googleapis";
import type { Config } from "../config.js";
import type { SlackImage } from "../slack/files.js";
import { createOAuth2Client } from "./google-auth.js";
import type { StorageBackend, UploadResult } from "./types.js";

export class GoogleDriveStorage implements StorageBackend {
  readonly name = "Google Drive";
  private drive;
  private folderId: string | null = null;
  private channelFolderCache = new Map<string, string>();

  constructor(private config: Config) {
    const auth = createOAuth2Client(config);
    this.drive = google.drive({ version: "v3", auth });
  }

  async ensureReady(channelId: string, channelName?: string): Promise<string> {
    const parentId = await this.ensureRootFolder();
    const cached = this.channelFolderCache.get(channelId);
    if (cached) return cached;

    const folderName = channelName
      ? `slack-${channelName}`
      : `slack-${channelId}`;

    const existing = await this.drive.files.list({
      q: `name='${folderName.replace(/'/g, "\\'")}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: "files(id, name)",
      spaces: "drive",
    });

    let folderId = existing.data.files?.[0]?.id;
    if (!folderId) {
      const created = await this.drive.files.create({
        requestBody: {
          name: folderName,
          mimeType: "application/vnd.google-apps.folder",
          parents: [parentId],
        },
        fields: "id",
      });
      folderId = created.data.id!;
    }

    this.channelFolderCache.set(channelId, folderId);
    return folderId;
  }

  async hasUploaded(image: SlackImage, folderId: string): Promise<boolean> {
    const marker = `slack-file-id:${image.id}`;
    const res = await this.drive.files.list({
      q: `fullText contains '${marker}' and '${folderId}' in parents and trashed=false`,
      fields: "files(id)",
      spaces: "drive",
      pageSize: 1,
    });
    if ((res.data.files?.length ?? 0) > 0) return true;

    // Fallback: match by appProperties if available
    const byProp = await this.drive.files.list({
      q: `'${folderId}' in parents and trashed=false and appProperties has { key='slackFileId' and value='${image.id}' }`,
      fields: "files(id)",
      spaces: "drive",
      pageSize: 1,
    });
    return (byProp.data.files?.length ?? 0) > 0;
  }

  async upload(
    localPath: string,
    image: SlackImage,
    folderId: string,
  ): Promise<UploadResult> {
    const already = await this.hasUploaded(image, folderId);
    if (already) {
      return { skipped: true, remoteId: image.id, url: undefined };
    }

    const created = await this.drive.files.create({
      requestBody: {
        name: image.name,
        parents: [folderId],
        description: `Archived from Slack. slack-file-id:${image.id}`,
        appProperties: {
          slackFileId: image.id,
          slackCreated: String(image.created),
        },
      },
      media: {
        mimeType: image.mimeType,
        body: createReadStream(localPath),
      },
      fields: "id, webViewLink",
    });

    return {
      skipped: false,
      remoteId: created.data.id!,
      url: created.data.webViewLink ?? undefined,
    };
  }

  private async ensureRootFolder(): Promise<string> {
    if (this.folderId) return this.folderId;
    if (this.config.GOOGLE_DRIVE_FOLDER_ID) {
      this.folderId = this.config.GOOGLE_DRIVE_FOLDER_ID;
      return this.folderId;
    }

    const name = "Slack Archives";
    const existing = await this.drive.files.list({
      q: `name='${name}' and mimeType='application/vnd.google-apps.folder' and trashed=false`,
      fields: "files(id, name)",
      spaces: "drive",
    });

    let id = existing.data.files?.[0]?.id;
    if (!id) {
      const created = await this.drive.files.create({
        requestBody: {
          name,
          mimeType: "application/vnd.google-apps.folder",
        },
        fields: "id",
      });
      id = created.data.id!;
    }
    this.folderId = id;
    return id;
  }
}
