import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { localTestMode } from "@/lib/testMode";
import { backupPassword, sealBackup, type BackupData } from "@/lib/backupFile";
import { sendDocument, telegramConfigured } from "@/lib/services/telegram";
import { todayTashkent } from "@/lib/services/messages";
import { formatDate } from "@/lib/date";
import { t } from "@/i18n";

/**
 * PO 27.11.2026 (034): backups. All business tables, read with the Owner's own rights, in one encrypted file.
 * Never in a backup: login codes, sessions, one-time Telegram link codes (they expire anyway); the order number
 * counters are rebuilt from the orders on restore (scripts/backup-restore.mjs).
 */
export const NOT_BACKED_UP = ["sessions", "otp_challenges", "telegram_link_codes", "telegram_logins", "order_number_counters", "schema_migrations"];

export class BackupError extends Error {
  constructor(public code: "no_password" | "forbidden", message: string) { super(message); }
}

export async function buildBackup(ctx: Ctx): Promise<{ file: Buffer; name: string; rows: number; tables: number }> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new BackupError("forbidden", "Faqat PRINTORA xodimi");
  const password = backupPassword();
  if (!password) throw new BackupError("no_password", "Zaxira paroli sozlanmagan (BACKUP_PASSWORD)");
  const tables = await withContext(ctx, async (db) => {
    const names = (await db.query("select tablename from pg_tables where schemaname = 'public' order by tablename")).rows
      .map((r) => r.tablename as string).filter((n) => !NOT_BACKED_UP.includes(n));
    const out: Record<string, unknown[]> = {};
    for (const n of names) out[n] = (await db.query(`select coalesce(json_agg(t), '[]'::json) as rows from "${n}" t`)).rows[0].rows;
    return out;
  });
  const createdAt = new Date().toISOString();
  const data: BackupData = { format: "printora-backup", version: 1, createdAt, testMode: localTestMode(), tables };
  const stamp = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tashkent", dateStyle: "short", timeStyle: "short" }).format(new Date()).replace(/[: ]/g, "-");
  return { file: sealBackup(data, password), name: `printora-zaxira-${stamp}.prbk`, rows: Object.values(tables).reduce((s, r) => s + r.length, 0), tables: Object.keys(tables).length };
}

/** the Owner downloads one now (logged) */
export async function downloadBackup(ctx: Ctx) {
  const b = await buildBackup(ctx);
  await withContext(ctx, (db) => audit(db, { zone: "internal", actorUserId: ctx.userId, action: "backup.download", entity: "backup", entityId: b.name, details: { rows: b.rows, bytes: b.file.length } }));
  return b;
}

/** the nightly run (03:00 Tashkent): once a night, the file to every Owner's own Telegram */
export async function runNightlyBackup(date = todayTashkent()): Promise<{ recipients: number; failed: number; bytes: number } | null> {
  if (!telegramConfigured() || !backupPassword()) return null;
  const cron = { zone: "cron" as const };
  const owners = await withContext(cron, async (db) =>
    (await db.query("select user_id, chat_id from backup_start($1::date)", [date])).rows as { user_id: string; chat_id: string | null }[]);
  if (!owners.length) return null;
  let failed = 0, bytes = 0;
  const chats = owners.filter((o) => o.chat_id);
  try {
    const b = await buildBackup({ zone: "internal", userId: owners[0].user_id });
    bytes = b.file.length;
    for (const o of chats) {
      if (!(await sendDocument(String(o.chat_id), b.name, b.file, t("backup.tgCaption", { date: formatDate(date), rows: b.rows })))) failed++;
    }
  } catch (e) {
    failed = chats.length || 1;
    console.warn("nightly backup failed:", (e as Error).message);
  }
  await withContext(cron, (db) => db.query("select backup_finish($1::date, $2, $3, $4)", [date, chats.length, failed, bytes]));
  return { recipients: chats.length, failed, bytes };
}

export interface BackupStatus { passwordSet: boolean; telegram: boolean; runs: { date: string; recipients: number | null; failed: number | null; bytes: number | null }[] }
export async function getBackupStatus(ctx: Ctx): Promise<BackupStatus> {
  if (ctx.zone !== "internal" || !ctx.userId) throw new BackupError("forbidden", "Faqat PRINTORA xodimi");
  const runs = await withContext(ctx, async (db) => (await db.query(
    "select run_date::text as d, recipients, failed, size_bytes from backup_runs order by run_date desc limit 14")).rows);
  return { passwordSet: !!backupPassword(), telegram: telegramConfigured(), runs: runs.map((r) => ({ date: r.d, recipients: r.recipients, failed: r.failed, bytes: r.size_bytes })) };
}
