import Icon from "@/components/Icon";
import TelegramConnect from "@/components/TelegramConnect";
import { requireInternal } from "@/lib/auth/server";
import AttendanceButtons from "@/components/AttendanceButtons";
import { myAttendance } from "@/lib/services/attendance";
import { getMyTasks } from "@/lib/services/payroll";
import { isLinked, telegramConfigured } from "@/lib/services/telegram";
import { t } from "@/i18n";
import MyTasksList from "./MyTasksList";

export const dynamic = "force-dynamic";
/** 031 (PO 25.11.2026): «Mening ishlarim» — every staff member sees only the work given to them. */
export default async function MyTasksPage() {
  const s = await requireInternal();
  const ctx = { zone: "internal" as const, userId: s.userId };
  const d = await getMyTasks(ctx);
  const tg = telegramConfigured();
  const linked = tg ? await isLinked(ctx) : false;
  return (
    <>
      <div className="page-head"><div><h1 className="staff-h1"><Icon name="check" size={26} />{t("tasks.title")}</h1><div className="muted small">{t("tasks.subtitle")}</div></div></div>
      {/* 055 (PO 30.11.2026) */}
      <AttendanceButtons {...await myAttendance(ctx)} />
      <MyTasksList open={d.open} approved={d.approved} />
      <TelegramConnect endpoint="/api/v1/internal/telegram" linked={linked} configured={tg} hint={t("myPay.tgHint")} />
    </>
  );
}
