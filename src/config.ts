import "dotenv/config";
import { z } from "zod";

const envSchema = z.object({
  SLACK_BOT_TOKEN: z.string().min(1),
  SLACK_APP_TOKEN: z.string().optional(),
  SLACK_SIGNING_SECRET: z.string().optional(),
  SLACK_CHANNEL_ID: z.string().optional(),
  STORAGE_BACKEND: z.enum(["drive", "photos"]).default("drive"),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REDIRECT_URI: z
    .string()
    .default("http://localhost:3001/oauth2callback"),
  GOOGLE_REFRESH_TOKEN: z.string().min(1),
  GOOGLE_DRIVE_FOLDER_ID: z.string().optional(),
  GOOGLE_PHOTOS_ALBUM_TITLE: z.string().default("Slack Archives"),
});

export type Config = z.infer<typeof envSchema>;

export function loadConfig(partial = false): Config {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const missing = parsed.error.issues
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("\n");
    if (!partial) {
      throw new Error(`Invalid configuration:\n${missing}`);
    }
  }
  return (parsed.success ? parsed.data : (process.env as unknown as Config));
}
