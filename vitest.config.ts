import { defineConfig } from "vitest/config";
import fs from "node:fs";
import path from "node:path";
if (fs.existsSync(".env")) process.loadEnvFile(".env");
process.env.DB_NAME = (process.env.DB_NAME ?? "printora") + "_test";
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname, "src") } },
  test: { include: ["tests/**/*.test.ts"], fileParallelism: false, testTimeout: 20000 },
});
