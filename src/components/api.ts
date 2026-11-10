"use client";
export interface ApiErr { code: string; message: string; details?: Record<string, string[]> }
export async function callApi<T = Record<string, unknown>>(url: string, body: unknown, method = "POST"): Promise<{ ok: true; data: T } | { ok: false; error: ApiErr }> {
  try {
    const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return { ok: false, error: json.error ?? { code: "http_" + res.status, message: "Xatolik" } };
    return { ok: true, data: json as T };
  } catch {
    return { ok: false, error: { code: "network", message: "Aloqa xatosi" } };
  }
}
