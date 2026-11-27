/** Review 27.11.2026: a request body larger than any real form is refused before validation (413). */
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import { MAX_JSON_BYTES, readJson } from "@/lib/http";

const req = (body: string) => new NextRequest("http://localhost:3000/api/v1/x", { method: "POST", headers: { "content-type": "application/json" }, body });
const schema = z.object({ items: z.array(z.number()).max(10) });

describe("request size", () => {
  it("a normal body is read; a huge one is refused; broken JSON is a 400", async () => {
    expect(await readJson(req(JSON.stringify({ items: [1, 2] })), schema)).toEqual({ data: { items: [1, 2] } });
    const huge = await readJson(req(JSON.stringify({ items: Array.from({ length: MAX_JSON_BYTES }, () => 1) })), schema);
    expect("error" in huge && huge.error.status).toBe(413);
    const bad = await readJson(req("{not json"), schema);
    expect("error" in bad && bad.error.status).toBe(400);
  });
});
