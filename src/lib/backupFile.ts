import { createCipheriv, randomBytes, scryptSync } from "node:crypto";
import { gzipSync } from "node:zlib";

/**
 * PO 27.11.2026 (034): the backup file. JSON of all business tables → gzip → AES-256-GCM with a key derived from the
 * backup password (scrypt). Layout: "PRBK1" | salt 16 | iv 12 | tag 16 | ciphertext. Reading it back (and restoring)
 * lives in scripts/backup-restore.mjs, so it also runs without the app.
 */
export const BACKUP_MAGIC = "PRBK1";
export interface BackupData {
  format: "printora-backup"; version: 1; createdAt: string; testMode: boolean;
  tables: Record<string, unknown[]>;
}

export function backupPassword(): string | null {
  const p = process.env.BACKUP_PASSWORD;
  return p && p.length >= 16 ? p : null;
}

export function sealBackup(data: BackupData, password: string): Buffer {
  const salt = randomBytes(16), iv = randomBytes(12);
  const key = scryptSync(password, salt, 32);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(gzipSync(Buffer.from(JSON.stringify(data), "utf8"))), c.final()]);
  return Buffer.concat([Buffer.from(BACKUP_MAGIC, "ascii"), salt, iv, c.getAuthTag(), body]);
}
