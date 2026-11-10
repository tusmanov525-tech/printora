import { redirect } from "next/navigation";
import { currentSession } from "@/lib/auth/server";
import { homeFor } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export default async function Home() {
  const s = await currentSession();
  redirect(s ? homeFor(s) : "/login");
}
