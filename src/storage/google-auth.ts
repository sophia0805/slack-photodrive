import { google } from "googleapis";
import type { Config } from "../config.js";

export function createOAuth2Client(config: Config) {
  const oauth2 = new google.auth.OAuth2(
    config.GOOGLE_CLIENT_ID,
    config.GOOGLE_CLIENT_SECRET,
    config.GOOGLE_REDIRECT_URI,
  );
  oauth2.setCredentials({ refresh_token: config.GOOGLE_REFRESH_TOKEN });
  return oauth2;
}

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/photoslibrary.appendonly",
  "https://www.googleapis.com/auth/photoslibrary.readonly.appcreateddata",
];
