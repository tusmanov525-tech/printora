import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { apiError, internalApi, readJson } from "@/lib/http";
import { BookOwnerError, bookInput, createBook } from "@/lib/services/books";

export async function POST(req: NextRequest) {
  const g = await internalApi(req, "books.manage");
  if ("error" in g) return g.error;
  const parsed = await readJson(req, bookInput);
  if ("error" in parsed) return parsed.error;
  try {
    const id = await createBook({ zone: "internal", userId: g.session.userId }, parsed.data);
    return NextResponse.json({ ok: true, id }, { status: 201 });
  } catch (e) {
    if (e instanceof BookOwnerError) return apiError(422, "owner", e.message, { orgId: [e.message] });
    throw e;
  }
}
