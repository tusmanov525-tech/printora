// D-60: points the Telegram bot at the hosted DEMO site's webhook (PO 13.11.2026).
//   node scripts/telegram-webhook.mjs https://printora-delta.vercel.app
// Token from .env (TELEGRAM_BOT_TOKEN); webhook secret from .env.neon (TELEGRAM_WEBHOOK_SECRET, created if missing).
// Prints no secrets.
import fs from "node:fs";
import crypto from "node:crypto";
import "./env.mjs";

const base = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https:\/\/[a-z0-9.-]+$/i.test(base)) { console.error("usage: node scripts/telegram-webhook.mjs https://<site>"); process.exit(2); }
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) { console.error("TELEGRAM_BOT_TOKEN missing in .env"); process.exit(2); }
const FILE = ".env.neon";
let text = fs.existsSync(FILE) ? fs.readFileSync(FILE, "utf8") : "";
let secret = /^TELEGRAM_WEBHOOK_SECRET=(.+)$/m.exec(text)?.[1];
if (!secret) {
  secret = crypto.randomBytes(32).toString("hex");
  fs.writeFileSync(FILE, text.replace(/\n*$/, "\n") + `TELEGRAM_WEBHOOK_SECRET=${secret}\n`, { mode: 0o600 });
}
const api = (m, body) => fetch(`https://api.telegram.org/bot${token}/${m}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
const r = await api("setWebhook", { url: `${base}/api/v1/telegram/webhook`, secret_token: secret, allowed_updates: ["message"], drop_pending_updates: true });
console.log("setWebhook:", r.ok ? "ok" : r.description);
await api("setMyDescription", { description: "PRINTORA — kitob buyurtmalari: holat va to‘lovlar haqida xabarlar." });
const info = await fetch(`https://api.telegram.org/bot${token}/getWebhookInfo`).then((x) => x.json());
console.log("webhook url:", info.result?.url, "| pending:", info.result?.pending_update_count, "| last error:", info.result?.last_error_message ?? "none");
