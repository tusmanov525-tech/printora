import fs from "node:fs";
if (fs.existsSync(".env")) process.loadEnvFile(".env");
const e = process.env;
export const dbName = (test) => (test ? `${e.DB_NAME}_test` : e.DB_NAME);
export const url = (role, test = false) => {
  const pw = role === "printora_migrator" ? e.DB_MIGRATOR_PASSWORD : e.DB_APP_PASSWORD;
  return `postgres://${role}:${encodeURIComponent(pw)}@${e.DB_HOST}:${e.DB_PORT}/${dbName(test)}` + (e.DB_SSL === "1" ? "?sslmode=verify-full" : "");
};
export const adminUrl = () => e.DB_ADMIN_URL;
export const isTest = process.argv.includes("--test");
