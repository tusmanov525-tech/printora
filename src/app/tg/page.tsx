import Brand from "@/components/Brand";
import { safeNext } from "@/lib/auth/telegramWebApp";
import TgEntry from "./TgEntry";

export const dynamic = "force-dynamic";
/** PO 15.11.2026: entry page of the store inside Telegram (Mini App). Signs the customer in and moves on. */
export default async function TgPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const next = safeNext((await searchParams).next);
  return (
    <div className="login-wrap">
      <div className="card login-card">
        <Brand />
        <TgEntry next={next} />
      </div>
    </div>
  );
}
