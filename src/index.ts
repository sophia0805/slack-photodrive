import "dotenv/config";
import { App } from "@slack/bolt";
import { loadConfig } from "./config.js";
import { syncChannelImages } from "./sync.js";

const config = loadConfig();

if (!config.SLACK_APP_TOKEN || !config.SLACK_SIGNING_SECRET) {
  console.error(
    "Socket Mode requires SLACK_APP_TOKEN and SLACK_SIGNING_SECRET. For one-off sync use: npm run sync",
  );
  process.exit(1);
}

const app = new App({
  token: config.SLACK_BOT_TOKEN,
  appToken: config.SLACK_APP_TOKEN,
  signingSecret: config.SLACK_SIGNING_SECRET,
  socketMode: true,
});

/** /archive-photos [dry-run] — backfill all images in this channel */
app.command("/archive-photos", async ({ command, ack, respond, client }) => {
  await ack();

  const dryRun = /\bdry-?run\b/i.test(command.text ?? "");
  const channelId = command.channel_id;

  await respond({
    response_type: "ephemeral",
    text: `Starting image archive to *${config.STORAGE_BACKEND === "photos" ? "Google Photos" : "Google Drive"}*${dryRun ? " (dry run)" : ""}…`,
  });

  let channelName: string | undefined;
  try {
    const info = await client.conversations.info({ channel: channelId });
    channelName =
      info.channel && "name" in info.channel ? info.channel.name : undefined;
  } catch {
    // ignore
  }

  try {
    const result = await syncChannelImages({
      config,
      client,
      channelId,
      channelName,
      dryRun,
    });

    const lines = [
      `*Archive complete* → ${result.storageName}`,
      `• Found: ${result.total}`,
      `• Uploaded: ${result.uploaded}`,
      `• Skipped (already archived / dry-run): ${result.skipped}`,
      `• Failed: ${result.failed}`,
    ];
    if (result.errors.length) {
      lines.push(
        "",
        "*Errors:*",
        ...result.errors.slice(0, 5).map((e) => `• ${e.file}: ${e.error}`),
      );
      if (result.errors.length > 5) {
        lines.push(`• …and ${result.errors.length - 5} more`);
      }
    }

    await respond({ response_type: "ephemeral", text: lines.join("\n") });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await respond({
      response_type: "ephemeral",
      text: `Archive failed: ${message}`,
    });
  }
});

/** Mention the bot with "archive" to trigger the same sync */
app.event("app_mention", async ({ event, client, say }) => {
  if (!/archive/i.test(event.text ?? "")) return;

  const dryRun = /\bdry-?run\b/i.test(event.text ?? "");
  await say({
    thread_ts: event.ts,
    text: `Archiving images from this channel to ${config.STORAGE_BACKEND === "photos" ? "Google Photos" : "Google Drive"}${dryRun ? " (dry run)" : ""}…`,
  });

  try {
    const result = await syncChannelImages({
      config,
      client,
      channelId: event.channel,
      dryRun,
    });
    await say({
      thread_ts: event.ts,
      text: `Done — ${result.uploaded} uploaded, ${result.skipped} skipped, ${result.failed} failed (${result.total} total) via ${result.storageName}.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    await say({ thread_ts: event.ts, text: `Archive failed: ${message}` });
  }
});

(async () => {
  await app.start();
  console.log(
    `⚡️ sstpslack running (storage=${config.STORAGE_BACKEND}). Use /archive-photos in a channel.`,
  );
})();
