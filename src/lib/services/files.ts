import { randomUUID } from "node:crypto";
import { z } from "zod";
import { withContext, type Ctx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { orderCode } from "@/lib/orderNumber";
import { cleanFileName, diskSpace, dropTemp, filesDir, keepUpload, removeStored, storedPath } from "@/lib/fileStore";

/** 074 (PO 17.12.2026): the PDF files of an order — uploaded on the site, downloaded, deleted from the server by PRINTORA. */
export class FileError extends Error {
  constructor(public code: "not_found" | "closed" | "printing" | "too_many" | "gone", message: string) { super(message); }
}

export interface OrderFile {
  id: string;
  orderId: string;
  fileName: string;
  sizeBytes: number;
  uploadedAt: string;
  uploadedBy: string | null;
  deletedAt: string | null;
  deletedBy: string | null;
  deleteReason: string | null;
}
const toFile = (r: Record<string, unknown>): OrderFile => ({
  id: r.id as string, orderId: r.order_id as string, fileName: r.file_name as string, sizeBytes: Number(r.size_bytes),
  uploadedAt: (r.uploaded_at as Date).toISOString(), uploadedBy: (r.uploaded_name as string) ?? null,
  deletedAt: r.deleted_at ? (r.deleted_at as Date).toISOString() : null, deletedBy: (r.deleted_name as string) ?? null,
  deleteReason: (r.delete_reason as string) ?? null,
});
const SELECT = `select f.*, uu.full_name as uploaded_name, du.full_name as deleted_name
  from order_files f left join users uu on uu.id = f.uploaded_by left join users du on du.id = f.deleted_by`;

/** Statuses a file may be added in (the database checks it too). */
export const OPEN_FOR_FILES = ["NEW", "CONFIRMED"];

export async function listOrderFiles(ctx: Ctx, orderId: string): Promise<OrderFile[]> {
  return withContext(ctx, async (db) =>
    (await db.query(`${SELECT} where f.order_id = $1 order by f.uploaded_at, f.id`, [orderId])).rows.map(toFile));
}

/** Before receiving the bytes: is the order there (RLS: the customer's own only) and open for files? */
export async function checkCanUpload(ctx: Ctx, orderId: string): Promise<void> {
  await withContext(ctx, async (db) => {
    const o = await db.query("select status from orders where id = $1", [orderId]);
    if (!o.rowCount) throw new FileError("not_found", "Buyurtma topilmadi");
    if (!OPEN_FOR_FILES.includes(o.rows[0].status)) throw new FileError("closed", "Fayl faqat «Yangi» yoki «Tasdiqlandi» buyurtmaga yuklanadi");
    const n = await db.query("select count(*)::int as n from order_files where order_id = $1 and deleted_at is null", [orderId]);
    if (n.rows[0].n >= 20) throw new FileError("too_many", "Bitta buyurtmaga 20 tadan ortiq fayl yuklab bo‘lmaydi");
  });
}

/** Records a received upload and moves it into place; if anything fails, the temporary file is removed. */
export async function saveOrderFile(ctx: Ctx, orderId: string, rawName: string | null, tmp: string, size: number): Promise<OrderFile> {
  const id = randomUUID();
  const fileName = cleanFileName(rawName);
  try {
    return await withContext(ctx, async (db) => {
      try {
        await db.query("insert into order_files(id, order_id, file_name, size_bytes, uploaded_by) values ($1,$2,$3,$4,$5)",
          [id, orderId, fileName, size, ctx.userId]);
      } catch (e) {
        const c = (e as { constraint?: string }).constraint;
        if (c === "order_files_order_open") throw new FileError("closed", "Fayl faqat «Yangi» yoki «Tasdiqlandi» buyurtmaga yuklanadi");
        if (c === "order_files_per_order") throw new FileError("too_many", "Bitta buyurtmaga 20 tadan ortiq fayl yuklab bo‘lmaydi");
        if ((e as { code?: string }).code === "42501" || (e as Error).message === "no such order") throw new FileError("not_found", "Buyurtma topilmadi");
        throw e;
      }
      const o = (await db.query("select o.org_id, o.org_number, g.order_prefix from orders o join organizations g on g.id = o.org_id where o.id = $1", [orderId])).rows[0];
      await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId: o.org_id, action: "file.upload", entity: "order_file", entityId: id,
        details: { order: orderCode(o.order_prefix, o.org_number), name: fileName, size } });
      await keepUpload(tmp, id); // last: if the commit then fails, the file is removed below
      return toFile((await db.query(`${SELECT} where f.id = $1`, [id])).rows[0]);
    });
  } catch (e) {
    await dropTemp(tmp);
    await removeStored(id).catch(() => undefined);
    throw e;
  }
}

/** For a download: the row (RLS: a customer sees only its own) and where the file is; every download is logged. */
export async function fileForDownload(ctx: Ctx, id: string): Promise<{ path: string; fileName: string; sizeBytes: number }> {
  return withContext(ctx, async (db) => {
    const r = await db.query("select id, org_id, file_name, size_bytes, deleted_at from order_files where id = $1", [id]);
    if (!r.rowCount) throw new FileError("not_found", "Fayl topilmadi");
    const f = r.rows[0];
    if (f.deleted_at) throw new FileError("gone", "Bu fayl serverdan o‘chirilgan");
    const dir = filesDir();
    if (!dir) throw new FileError("gone", "Bu serverda fayl saqlash yoqilmagan");
    await audit(db, { zone: ctx.zone, actorUserId: ctx.userId, orgId: f.org_id, action: "file.download", entity: "order_file", entityId: id,
      details: { name: f.file_name } });
    return { path: storedPath(dir, id), fileName: f.file_name, sizeBytes: Number(f.size_bytes) };
  });
}

export const deleteInput = z.object({ reason: z.string().trim().min(3, "Sababni yozing (kamida 3 harf)").max(300) });

/** PRINTORA deletes a file from the server: the row is marked (who, when, why), then the file leaves the disk. */
export async function deleteOrderFile(ctx: Ctx, id: string, reason: string): Promise<void> {
  if (ctx.zone !== "internal") throw new FileError("not_found", "Fayl topilmadi");
  await withContext(ctx, async (db) => {
    const r = await db.query(`select f.org_id, f.file_name, f.size_bytes, f.deleted_at, o.status, o.org_number, g.order_prefix
        from order_files f join orders o on o.id = f.order_id join organizations g on g.id = o.org_id where f.id = $1 for update of f`, [id]);
    if (!r.rowCount) throw new FileError("not_found", "Fayl topilmadi");
    const f = r.rows[0];
    if (f.deleted_at) throw new FileError("gone", "Bu fayl allaqachon o‘chirilgan");
    if (f.status === "PRINTING") throw new FileError("printing", "Buyurtma bosmada — faylini hozir o‘chirib bo‘lmaydi");
    await db.query("update order_files set deleted_at = now(), deleted_by = $2, delete_reason = $3 where id = $1", [id, ctx.userId, reason]);
    await audit(db, { zone: "internal", actorUserId: ctx.userId, orgId: f.org_id, action: "file.delete", entity: "order_file", entityId: id,
      details: { order: orderCode(f.order_prefix, f.org_number), name: f.file_name, size: Number(f.size_bytes), reason } });
  });
  await removeStored(id); // after the commit: the row already says it is deleted
}

export interface FileRow extends OrderFile { orderCode: string; orderStatus: string; orgName: string }
/** /internal/files: every file, newest first, with how much room they take and how much is free. */
export async function listAllFiles(ctx: Ctx, opts: { q?: string; deleted?: boolean; limit?: number }) {
  const q = (opts.q ?? "").trim().slice(0, 100);
  const rows = await withContext(ctx, async (db) => (await db.query(
    `select f.*, uu.full_name as uploaded_name, du.full_name as deleted_name, o.status as order_status, o.org_number, g.order_prefix, g.name as org_name
       from order_files f join orders o on o.id = f.order_id join organizations g on g.id = o.org_id
       left join users uu on uu.id = f.uploaded_by left join users du on du.id = f.deleted_by
      where ($1::boolean or f.deleted_at is null)
        and ($2 = '' or g.name ilike '%' || $2 || '%' or f.file_name ilike '%' || $2 || '%' or (g.order_prefix || '-' || lpad(o.org_number::text, 6, '0')) ilike '%' || $2 || '%')
      order by f.uploaded_at desc limit $3`, [!!opts.deleted, q, Math.min(opts.limit ?? 300, 1000)])).rows);
  const totals = await withContext(ctx, async (db) => (await db.query(
    "select count(*)::int as n, coalesce(sum(size_bytes), 0)::bigint as bytes from order_files where deleted_at is null")).rows[0]);
  return {
    files: rows.map((r): FileRow => ({ ...toFile(r), orderCode: orderCode(r.order_prefix, r.org_number), orderStatus: r.order_status, orgName: r.org_name })),
    keptCount: totals.n as number,
    keptBytes: Number(totals.bytes),
    disk: await diskSpace().catch(() => null),
    enabled: !!filesDir(),
  };
}
