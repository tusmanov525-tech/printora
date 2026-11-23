import fs from "node:fs";
if (fs.existsSync(".env")) process.loadEnvFile(".env");
const e = process.env;
export const dbName = (test) => (test ? `${e.DB_NAME}_test` : e.DB_NAME);
export const url = (role, test = false) => {
  const pw = role === "printora_migrator" ? e.DB_MIGRATOR_PASSWORD : e.DB_APP_PASSWORD;
  // DB_SSL: "1" = TLS with certificate check (Neon); "no-verify" = TLS without certificate check — only for
  // scripts/railway-setup.mjs over Railway's public TCP proxy, whose PostgreSQL uses a self-signed certificate (23.11.2026)
  const ssl = e.DB_SSL === "1" ? "?sslmode=verify-full" : e.DB_SSL === "no-verify" ? "?sslmode=no-verify" : "";
  return `postgres://${role}:${encodeURIComponent(pw)}@${e.DB_HOST}:${e.DB_PORT}/${dbName(test)}` + ssl;
};
export const adminUrl = () => e.DB_ADMIN_URL;
export const isTest = process.argv.includes("--test");
