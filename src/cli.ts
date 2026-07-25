import "dotenv/config";
import { WebClient } from "@slack/web-api";
import { loadConfig } from "./config.js";
import { syncChannelImages } from "./sync.js";

async function main() {
  const config = loadConfig();
  const channelId = process.argv[2] || config.SLACK_CHANNEL_ID;
  const dryRun = process.argv.includes("--dry-run");

  if (!channelId) {
    console.error(
      "Usage: npm run sync -- <CHANNEL_ID> [--dry-run]\nOr set SLACK_CHANNEL_ID in .env",
    );
    process.exit(1);
  }

  const client = new WebClient(config.SLACK_BOT_TOKEN);

  let channelName: string | undefined;
  try {
    const info = await client.conversations.info({ channel: channelId });
    channelName = info.channel && "name" in info.channel ? info.channel.name : undefined;
  } catch {
    // Bot may lack conversations.info; folder will use channel id
  }

  console.log(
    `Archiving images from ${channelName ? `#${channelName}` : channelId} → ${config.STORAGE_BACKEND}${dryRun ? " (dry run)" : ""}`,
  );

  const result = await syncChannelImages({
    config,
    client,
    channelId,
    channelName,
    dryRun,
    onProgress: (p) => {
      if (p.phase === "listing") {
        process.stdout.write(`\rListing images… ${p.listed ?? 0}`);
      } else if (p.phase === "uploading") {
        const done =
          (p.uploaded ?? 0) + (p.skipped ?? 0) + (p.failed ?? 0);
        process.stdout.write(
          `\rUploading ${done}/${p.total ?? 0}  (↑${p.uploaded ?? 0} skip${p.skipped ?? 0} ✗${p.failed ?? 0})  ${p.current ?? ""}          `,
        );
        if (p.error) console.error(`\n  error: ${p.error}`);
      }
    },
  });

  console.log("\n\nDone.");
  console.log(`  Storage : ${result.storageName}`);
  console.log(`  Total   : ${result.total}`);
  console.log(`  Uploaded: ${result.uploaded}`);
  console.log(`  Skipped : ${result.skipped}`);
  console.log(`  Failed  : ${result.failed}`);
  if (result.errors.length) {
    console.log("\nFailures:");
    for (const e of result.errors) {
      console.log(`  - ${e.file}: ${e.error}`);
    }
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
