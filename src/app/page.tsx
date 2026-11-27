import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth/server";
import { homeFor } from "@/lib/auth/session";
import { publicCatalog } from "@/lib/services/landing";
import { telegramConfigured } from "@/lib/services/telegram";
import Landing from "./Landing";

export const dynamic = "force-dynamic";
/** PO 27.11.2026: visitors see the landing page; signed-in people go straight to their cabinet. */
export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const s = await currentSession();
  if (s) redirect(homeFor(s));
  const q = ((await searchParams).q ?? "").slice(0, 80);
  const { books, all } = await publicCatalog(q);
  return <Landing books={books} all={all} q={q} bot={telegramConfigured() ? process.env.TELEGRAM_BOT_USERNAME ?? null : null} />;
}
