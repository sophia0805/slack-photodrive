# SSTP Slack → Google Photo Archive

Backfills every image previously uploaded to a Slack channel and stores them in **Google Drive** (default) or **Google Photos**.

## What it does

1. Lists all image files in a channel via Slack `files.list`
2. Downloads each image with the bot token
3. Uploads to your chosen Google backend
4. Skips files already archived (idempotent re-runs)

**Triggers**

| Method | How |
|--------|-----|
| Slash command | `/archive-photos` in the channel (optional `dry-run`) |
| @mention | `@Photo Archive archive` |
| CLI | `npm run sync -- C0123ABCD` |

## Setup

### 1. Install

```bash
cp .env.example .env
npm install
```

### 2. Create the Slack app

1. Go to [api.slack.com/apps](https://api.slack.com/apps) → **Create New App** → **From a manifest**
2. Paste `slack-app-manifest.yml`
3. Install the app to your workspace
4. Copy into `.env`:
   - **Bot User OAuth Token** → `SLACK_BOT_TOKEN`
   - **Signing Secret** → `SLACK_SIGNING_SECRET`
5. Under **Basic Information → App-Level Tokens**, create a token with `connections:write` → `SLACK_APP_TOKEN`
6. Invite the bot to the channel: `/invite @Photo Archive`

### 3. Google Cloud OAuth

1. [Google Cloud Console](https://console.cloud.google.com/) → create/select a project
2. Enable APIs:
   - **Google Drive API** (if using Drive)
   - **Google Photos Library API** (if using Photos)
3. **APIs & Services → Credentials → Create Credentials → OAuth client ID**
   - Application type: **Desktop app** (or Web with redirect `http://localhost:3001/oauth2callback`)
4. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in `.env`
5. Run:

```bash
npm run auth:google
```

6. Paste the printed `GOOGLE_REFRESH_TOKEN` into `.env`

### 4. Choose storage

```env
# Recommended for bulk archives
STORAGE_BACKEND=drive

# Or Google Photos (album per channel)
STORAGE_BACKEND=photos
GOOGLE_PHOTOS_ALBUM_TITLE=Slack Archives
```

Optional: set `GOOGLE_DRIVE_FOLDER_ID` to an existing Drive folder. Otherwise the app creates **Slack Archives** / `slack-<channel>`.

## Run

**One-shot backfill (no Socket Mode needed):**

```bash
npm run sync -- C0CHANNELID
npm run sync -- C0CHANNELID --dry-run
```

**Always-on bot:**

```bash
npm run dev
# or
npm run build && npm start
```

Then in Slack: `/archive-photos`

## Notes

- **Google Drive** is the better archival target (folders, search, no album quirks).
- **Google Photos** uploads into an app-created album using `photoslibrary.appendonly`. Dedup is best-effort via media descriptions.
- Re-running is safe: Drive uses `appProperties.slackFileId`; Photos checks album descriptions for `slack-file-id:…`.
- The bot needs access to the channel (public: invite; private: invite).

## Project layout

```
src/
  index.ts              Slack Bolt app (slash + mention)
  cli.ts                One-shot sync CLI
  auth-google.ts        OAuth helper for refresh token
  sync.ts               Orchestration
  slack/files.ts        List + download Slack images
  storage/
    google-drive.ts
    google-photos.ts
```
