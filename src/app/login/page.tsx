import { redirect } from "next/navigation";
import Brand from "@/components/Brand";
import { currentSession } from "@/lib/auth/server";
import { homeFor } from "@/lib/auth/session";
import LoginForm from "./LoginForm";

export const dynamic = "force-dynamic";
export default async function LoginPage({ searchParams }: { searchParams: Promise<{ no_access?: string }> }) {
  const sp = await searchParams;
  const s = await currentSession();
  if (s && homeFor(s) !== "/login?no_access=1") redirect(homeFor(s));
  return (
    <div className="login-wrap">
      <div className="card login-card">
        <Brand />
        <LoginForm noAccess={sp.no_access === "1"} />
      </div>
    </div>
  );
}
