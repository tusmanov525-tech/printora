// Presentation demo v0.1 (PO 10.11.2026): one command to start the local demo.
//   npm run demo
// 1) refuses anything but a local database and a non-production run;
// 2) adds demo data if missing (scripts/demo-seed.mjs — only adds TEST rows, never changes or deletes);
// 3) starts the development server with local test mode on (OTP code shown on screen, no SMS, no real payments).
// Nothing here is used by production: `npm run build` / `npm start` do not run this file, and local test mode
// is refused in production by src/instrumentation.ts.
import { spawn, spawnSync } from "node:child_process";
import "./env.mjs";

const e = process.env;
if (e.NODE_ENV === "production") { console.error("demo: refused — not for production"); process.exit(2); }
if (!["localhost", "127.0.0.1", "::1"].includes(e.DB_HOST)) { console.error("demo: refused — local database only (DB_HOST)"); process.exit(2); }

const seed = spawnSync(process.execPath, ["scripts/demo-seed.mjs"], { stdio: "inherit" });
if (seed.status !== 0) { console.error("demo: demo data step failed — see the message above"); process.exit(seed.status ?? 1); }

const env = { ...e, PRINTORA_LOCAL_TEST_MODE: "1", DEV_OTP_ECHO: "1", ALLOW_UNVERIFIED_DELIVERY: "1" };
console.log(`
PRINTORA — presentation demo (LOCAL TEST MODE)
  Admin (desktop):        http://localhost:3000/internal          login +998 90 000 00 02 (PRINTORA Admin)
  Customer store (phone): http://localhost:3000/workspace         login +998 90 000 00 31 (Ilm Nuri, DEMO)
  Other demo customers:   +998 90 000 00 32 … 36
  The one-time login code is shown on the login page (no SMS in test mode).
  Stop: Ctrl+C
`);
const next = spawn(process.execPath, ["node_modules/next/dist/bin/next", "dev", "-p", "3000"], { stdio: "inherit", env });
next.on("exit", (code) => process.exit(code ?? 0));
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => next.kill(sig));
