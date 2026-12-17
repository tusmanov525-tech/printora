import { createWriteStream } from "node:fs";
import { once } from "node:events";
import { mkdir, rename, rm, statfs } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

/**
 * 074 (PO 17.12.2026): order PDF files on the server's own disk.
 * FILES_DIR — a folder OUTSIDE the site folder (on the server e.g. /var/lib/printora/files). Not set: uploads are off
 * (the demo site on Vercel has no lasting disk). Files are named by the database row id, never by the customer's name.
 */
const MB = 1024 * 1024;
export function filesDir(): string | null {
  const d = process.env.FILES_DIR?.trim();
  return d ? path.resolve(d) : null;
}
/** Largest file (FILES_MAX_MB, default 200 MB — the server disk is 30 GB). */
export function maxFileBytes(): number {
  const n = Number(process.env.FILES_MAX_MB);
  return (Number.isFinite(n) && n >= 1 && n <= 2048 ? Math.floor(n) : 200) * MB;
}
/** Always left free on the disk so the database and the system never run out of room (FILES_KEEP_FREE_MB, default 3 GB). */
export function keepFreeBytes(): number {
  const n = Number(process.env.FILES_KEEP_FREE_MB);
  return (Number.isFinite(n) && n >= 100 ? Math.floor(n) : 3072) * MB;
}

export class FileStoreError extends Error {
  constructor(public code: "off" | "too_large" | "not_pdf" | "disk_full" | "empty", message: string) { super(message); }
}

export const storedPath = (dir: string, id: string) => path.join(dir, `${id}.pdf`);

export async function diskSpace(): Promise<{ freeBytes: number; totalBytes: number } | null> {
  const dir = filesDir();
  if (!dir) return null;
  await mkdir(dir, { recursive: true });
  const s = await statfs(dir);
  return { freeBytes: Number(s.bavail) * Number(s.bsize), totalBytes: Number(s.blocks) * Number(s.bsize) };
}

/** A safe name to show and to download with: no folders, no control characters, ends with .pdf. */
export function cleanFileName(raw: string | null | undefined): string {
  let n = (raw ?? "").normalize("NFC").replace(/^.*[\\/]/, "").replace(/[\u0000-\u001f\u007f"<>|:*?]/g, "").replace(/\s+/g, " ").trim();
  n = n.replace(/\.pdf$/i, "").slice(0, 190).trim();
  return (n || "fayl") + ".pdf";
}

/**
 * Writes the request body to a temporary file in FILES_DIR: stops as soon as it is bigger than allowed,
 * and keeps it only if it really is a PDF (it starts with «%PDF-»). Returns the temporary path and the size.
 */
export async function receiveUpload(body: ReadableStream<Uint8Array> | null, declaredBytes: number | null): Promise<{ tmp: string; size: number }> {
  const dir = filesDir();
  if (!dir) throw new FileStoreError("off", "Bu serverda fayl saqlash yoqilmagan");
  const max = maxFileBytes();
  if (declaredBytes !== null && declaredBytes > max) throw new FileStoreError("too_large", `Fayl juda katta: eng ko‘pi ${max / MB} MB`);
  const space = await diskSpace();
  if (space && space.freeBytes - (declaredBytes ?? max) < keepFreeBytes()) {
    throw new FileStoreError("disk_full", "Serverda joy qolmadi. Eski fayllarni o‘chiring yoki PRINTORA bilan bog‘laning");
  }
  if (!body) throw new FileStoreError("empty", "Fayl bo‘sh");
  const tmp = path.join(dir, `.upload-${randomUUID()}`);
  const out = createWriteStream(tmp, { flags: "wx" });
  const opened = once(out, "open");
  let size = 0;
  let head = Buffer.alloc(0);
  try {
    await opened;
    const reader = body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel().catch(() => undefined); throw new FileStoreError("too_large", `Fayl juda katta: eng ko‘pi ${max / MB} MB`); }
      if (head.length < 5) {
        head = Buffer.concat([head, Buffer.from(value.subarray(0, 5))]);
        if (head.length >= 5 && head.subarray(0, 5).toString("latin1") !== "%PDF-") {
          await reader.cancel().catch(() => undefined);
          throw new FileStoreError("not_pdf", "Bu PDF fayl emas. Faqat PDF yuklash mumkin");
        }
      }
      if (!out.write(value)) await once(out, "drain"); // events.once removes its own listeners (no pile-up on big files)
    }
    if (size < 5) throw new FileStoreError(size === 0 ? "empty" : "not_pdf", size === 0 ? "Fayl bo‘sh" : "Bu PDF fayl emas. Faqat PDF yuklash mumkin");
    out.end();
    await once(out, "finish");
    return { tmp, size };
  } catch (e) {
    out.destroy();
    await rm(tmp, { force: true });
    throw e;
  }
}

export async function keepUpload(tmp: string, id: string): Promise<void> {
  await rename(tmp, storedPath(filesDir()!, id));
}
export async function dropTemp(tmp: string): Promise<void> {
  await rm(tmp, { force: true });
}
/** Removes a stored file from the disk; a file already gone is not an error. */
export async function removeStored(id: string): Promise<boolean> {
  const dir = filesDir();
  if (!dir) return false;
  await rm(storedPath(dir, id), { force: true });
  return true;
}
