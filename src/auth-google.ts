import "dotenv/config";
import http from "node:http";
import { URL } from "node:url";
import { google } from "googleapis";
import { GOOGLE_SCOPES } from "./storage/google-auth.js";

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const redirectUri =
  process.env.GOOGLE_REDIRECT_URI ?? "http://localhost:3001/oauth2callback";

if (!clientId || !clientSecret) {
  console.error(
    "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.",
  );
  process.exit(1);
}

const oauth2 = new google.auth.OAuth2(clientId, clientSecret, redirectUri);
const authUrl = oauth2.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: GOOGLE_SCOPES,
});

const listenUrl = new URL(redirectUri);
const port = Number(listenUrl.port || 3001);

console.log("\nOpen this URL in your browser to authorize Google:\n");
console.log(authUrl);
console.log(`\nWaiting for callback on ${redirectUri} ...\n`);

const server = http.createServer(async (req, res) => {
  try {
    if (!req.url?.startsWith(listenUrl.pathname)) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const url = new URL(req.url, `http://localhost:${port}`);
    const code = url.searchParams.get("code");
    if (!code) {
      res.writeHead(400);
      res.end("Missing code");
      return;
    }

    const { tokens } = await oauth2.getToken(code);
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end(
      "<h1>Authorized</h1><p>You can close this tab and return to the terminal.</p>",
    );

    console.log("\nAdd this to your .env file:\n");
    console.log(`GOOGLE_REFRESH_TOKEN=${tokens.refresh_token ?? ""}`);
    if (!tokens.refresh_token) {
      console.log(
        "\n(No refresh token returned. Revoke app access at https://myaccount.google.com/permissions and try again with prompt=consent.)",
      );
    }

    server.close();
    process.exit(0);
  } catch (err) {
    console.error(err);
    res.writeHead(500);
    res.end("Auth failed");
    process.exit(1);
  }
});

server.listen(port);
