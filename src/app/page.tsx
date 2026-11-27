import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth/server";
import { homeFor } from "@/lib/auth/session";
import { publicCatalog, publicSite, publicTariff } from "@/lib/services/landing";
import { telegramConfigured } from "@/lib/services/telegram";
import Landing from "./Landing";

export const dynamic = "force-dynamic";
/** PO 27.11.2026: visitors see the landing page; signed-in people go straight to their cabinet. */
export default async function Home({ searchParams }: { searchParams: Promise<{ q?: string; preview?: string }> }) {
  const sp = await searchParams;
  const s = await currentSession();
  if (s && sp.preview !== "1") redirect(homeFor(s)); // 038: «Saytni ochish» lets a signed-in person look at it
  const q = (sp.q ?? "").slice(0, 80);
  const [{ books, all }, site, tariff] = await Promise.all([publicCatalog(q), publicSite(), publicTariff()]);
  return <Landing books={books} all={all} q={q} site={site} tariff={tariff} bot={telegramConfigured() ? process.env.TELEGRAM_BOT_USERNAME ?? null : null} />;
}
