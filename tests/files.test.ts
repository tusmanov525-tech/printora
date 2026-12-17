/** 074_order_files (PO 17.12.2026): order PDFs on the server — uploaded, downloaded, deleted by PRINTORA with a reason. */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import pg from "pg";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { closePool, withContext } from "@/lib/db";
import { cleanFileName, FileStoreError, receiveUpload } from "@/lib/fileStore";
import { checkCanUpload, deleteOrderFile, FileError, fileForDownload, listAllFiles, listOrderFiles, saveOrderFile } from "@/lib/services/files";
import { formatBytes } from "@/lib/fileSize";
import { expectPgError, fixtures, migratorUrl, PG, resetDb } from "./helpers";

let f: Awaited<ReturnType<typeof fixtures>>;
let dir = "";
async function asMigrator(sql: string, args: unknown[] = []) {
  const c = new pg.Client({ connectionString: migratorUrl() });
  await c.connect();
  try { return await c.query(sql, args); } finally { await c.end(); }
}
const I = () => ({ zone: "internal" as const, userId: f.admin });
const WA = () => ({ zone: "workspace" as const, orgId: f.orgA, userId: f.userA });
const WB = () => ({ zone: "workspace" as const, orgId: f.orgB, userId: f.userB });
const body = (s: string | Buffer) => new Blob([new Uint8Array(typeof s === "string" ? Buffer.from(s) : s)]).stream();
const PDF = "%PDF-1.7\n1 0 obj <<>> endobj\ntrailer <<>>\n%%EOF\n";
async function upload(ctx: ReturnType<typeof WB> | ReturnType<typeof I>, orderId: string, name = "Kitob.pdf", content: string | Buffer = PDF) {
  await checkCanUpload(ctx, orderId);
  const { tmp, size } = await receiveUpload(body(content), null);
  return saveOrderFile(ctx, orderId, name, tmp, size);
}
const FLOW = ["NEW", "CONFIRMED", "PRINTING", "READY", "DELIVERED"];
/** moves the order forward step by step (the database allows only the next status) */
async function setStatus(id: string, to: string) {
  const cur = (await asMigrator("select status from orders where id = $1", [id])).rows[0].status as string;
  for (const s of FLOW.slice(FLOW.indexOf(cur) + 1, FLOW.indexOf(to) + 1)) await asMigrator("update orders set status = $2 where id = $1", [id, s]);
}

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "printora-files-"));
  vi.stubEnv("FILES_DIR", dir);
  vi.stubEnv("FILES_KEEP_FREE_MB", "100");
  await resetDb(); f = await fixtures();
});
afterEach(() => { vi.unstubAllEnvs(); rmSync(dir, { recursive: true, force: true }); });
afterAll(async () => { await resetDb(); await closePool(); });

describe("order files", () => {
  it("the customer uploads a PDF to its own new order; it is on the disk under the row id; both sides see and download it", async () => {
    const file = await upload(WB(), f.orderB, "C:\\Users\\x\\Ingliz tili 5-sinf.PDF");
    expect(file).toMatchObject({ fileName: "Ingliz tili 5-sinf.pdf", sizeBytes: Buffer.byteLength(PDF), uploadedBy: "Owner B", deletedAt: null });
    expect(readdirSync(dir)).toEqual([`${file.id}.pdf`]); // no temporary file is left
    expect(readFileSync(path.join(dir, `${file.id}.pdf`), "utf8")).toBe(PDF);
    expect((await listOrderFiles(I(), f.orderB)).map((x) => x.id)).toEqual([file.id]);
    expect((await fileForDownload(WB(), file.id)).path).toBe(path.join(dir, `${file.id}.pdf`));
    expect((await fileForDownload(I(), file.id)).fileName).toBe("Ingliz tili 5-sinf.pdf");
    const log = await asMigrator("select action, actor_user_id from audit_log where entity = 'order_file' order by id");
    expect(log.rows.map((r) => r.action)).toEqual(["file.upload", "file.download", "file.download"]);
  });

  it("another customer neither sees, downloads nor uploads to it", async () => {
    const file = await upload(WB(), f.orderB);
    expect(await listOrderFiles(WA(), f.orderB)).toEqual([]);
    await expect(fileForDownload(WA(), file.id)).rejects.toMatchObject({ code: "not_found" });
    await expect(checkCanUpload(WA(), f.orderB)).rejects.toMatchObject({ code: "not_found" });
    // even past the first check, the database refuses the row
    const { tmp, size } = await receiveUpload(body(PDF), null);
    await expect(saveOrderFile(WA(), f.orderB, "x.pdf", tmp, size)).rejects.toBeInstanceOf(FileError);
    expect(readdirSync(dir)).toEqual([`${file.id}.pdf`]); // the refused upload left nothing
  });

  it("only a PDF, only up to the size limit, never on a full disk", async () => {
    await expect(receiveUpload(body("hello world"), null)).rejects.toMatchObject({ code: "not_pdf" });
    await expect(receiveUpload(body(""), null)).rejects.toMatchObject({ code: "empty" });
    vi.stubEnv("FILES_MAX_MB", "1");
    await expect(receiveUpload(body(Buffer.concat([Buffer.from("%PDF-"), Buffer.alloc(1024 * 1024)])), null)).rejects.toMatchObject({ code: "too_large" });
    await expect(receiveUpload(body(PDF), 5 * 1024 * 1024)).rejects.toMatchObject({ code: "too_large" });
    vi.stubEnv("FILES_KEEP_FREE_MB", String(1024 * 1024 * 1024)); // «keep 1 PB free»: no disk is that big
    await expect(receiveUpload(body(PDF), null)).rejects.toMatchObject({ code: "disk_full" });
    vi.stubEnv("FILES_DIR", "");
    await expect(receiveUpload(body(PDF), null)).rejects.toBeInstanceOf(FileStoreError);
    expect(readdirSync(dir)).toEqual([]);
  });

  it("only to a new or confirmed order; at most 20 per order; a refused upload leaves nothing", async () => {
    await setStatus(f.orderB, "CONFIRMED");
    for (let i = 0; i < 19; i++) await upload(I(), f.orderB, `f${i}.pdf`);
    await upload(WB(), f.orderB, "f19.pdf"); // «Tasdiqlandi»: still open
    await expect(upload(I(), f.orderB)).rejects.toMatchObject({ code: "too_many" });
    await setStatus(f.orderB, "PRINTING");
    await expect(checkCanUpload(WB(), f.orderB)).rejects.toMatchObject({ code: "closed" });
    const { tmp, size } = await receiveUpload(body(PDF), null);
    await expect(saveOrderFile(WB(), f.orderB, "x.pdf", tmp, size)).rejects.toMatchObject({ code: "closed" });
    expect(readdirSync(dir).length).toBe(20); // the refused one left nothing
  });

  it("PRINTORA deletes a file: it leaves the disk, the row says who, when and why; a download then says «deleted»", async () => {
    const a = await upload(WB(), f.orderB, "a.pdf");
    const b = await upload(WB(), f.orderB, "b.pdf");
    await expect(deleteOrderFile(WB(), a.id, "kerak emas")).rejects.toMatchObject({ code: "not_found" }); // not a customer
    await deleteOrderFile(I(), a.id, "Buyurtma tugadi");
    expect(existsSync(path.join(dir, `${a.id}.pdf`))).toBe(false);
    expect(existsSync(path.join(dir, `${b.id}.pdf`))).toBe(true); // only that one
    const rows = await listOrderFiles(I(), f.orderB);
    expect(rows.find((x) => x.id === a.id)).toMatchObject({ deletedBy: "Admin", deleteReason: "Buyurtma tugadi" });
    // the customer sees that it was deleted and why (not the staff member's name)
    expect((await listOrderFiles(WB(), f.orderB)).find((x) => x.id === a.id)).toMatchObject({ deletedBy: null, deleteReason: "Buyurtma tugadi" });
    expect(rows.find((x) => x.id === a.id)!.deletedAt).not.toBeNull();
    await expect(fileForDownload(WB(), a.id)).rejects.toMatchObject({ code: "gone" });
    await expect(deleteOrderFile(I(), a.id, "yana")).rejects.toMatchObject({ code: "gone" });
    const log = await asMigrator("select details from audit_log where action = 'file.delete'");
    expect(log.rows[0].details).toMatchObject({ name: "a.pdf", reason: "Buyurtma tugadi" });
    const all = await listAllFiles(I(), {});
    expect(all).toMatchObject({ keptCount: 1, keptBytes: b.sizeBytes, enabled: true });
    expect(all.files.map((x) => x.id)).toEqual([b.id]);
    expect((await listAllFiles(I(), { deleted: true })).files.map((x) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect((await listAllFiles(I(), { q: "OB-0000" })).files.length).toBe(1);
    expect((await listAllFiles(I(), { q: "yo'q narsa" })).files.length).toBe(0);
  });

  it("not while the order is being printed; afterwards yes (READY / DELIVERED / CANCELLED)", async () => {
    const a = await upload(WB(), f.orderB);
    await setStatus(f.orderB, "PRINTING");
    await expect(deleteOrderFile(I(), a.id, "sabab bor")).rejects.toMatchObject({ code: "printing" });
    expect(existsSync(path.join(dir, `${a.id}.pdf`))).toBe(true);
    await setStatus(f.orderB, "READY");
    await deleteOrderFile(I(), a.id, "sabab bor");
    expect(existsSync(path.join(dir, `${a.id}.pdf`))).toBe(false);
  });

  it("the database: a file row is never edited, deleted only in one's own name, never by a customer", async () => {
    const a = await upload(WB(), f.orderB);
    await expect(withContext(I(), (db) => db.query("update order_files set file_name = 'x.pdf' where id = $1", [a.id]))).rejects.toMatchObject({ code: "42501" });
    await expect(withContext(I(), (db) => db.query("delete from order_files where id = $1", [a.id]))).rejects.toMatchObject({ code: "42501" });
    await expectPgError(withContext(I(), (db) => db.query("update order_files set deleted_at = now(), deleted_by = $2, delete_reason = 'boshqa odam' where id = $1", [a.id, f.userB])), PG.raised);
    const n = await withContext(WB(), (db) => db.query("update order_files set deleted_at = now(), deleted_by = $2, delete_reason = 'mijoz' where id = $1", [a.id, f.userB]));
    expect(n.rowCount).toBe(0); // RLS: the customer cannot touch it
    await expectPgError(withContext(I(), (db) => db.query("update order_files set deleted_at = now(), deleted_by = $2, delete_reason = 'x' where id = $1", [a.id, f.admin])),
      PG.check("order_files_delete_reason_check"));
  });

  it("names and sizes for people", () => {
    expect(cleanFileName("../../etc/passwd")).toBe("passwd.pdf");
    expect(cleanFileName('a<b>"c|d?.pdf')).toBe("abcd.pdf");
    expect(cleanFileName("")).toBe("fayl.pdf");
    expect(cleanFileName("x".repeat(500)).length).toBeLessThanOrEqual(200);
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1,5 KB");
    expect(formatBytes(250 * 1024 * 1024)).toBe("250 MB");
  });
});
