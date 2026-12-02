import Link from "next/link";
import { requireInternal } from "@/lib/auth/server";
import { getTemplate } from "@/lib/services/contracts";
import { formatDateTime } from "@/lib/date";
import { t } from "@/i18n";
import TemplateEditor from "./TemplateEditor";

export const dynamic = "force-dynamic";
/** 070 (PO 02.12.2026): the common contract text — the Owner only */
export default async function ContractTextPage() {
  const s = await requireInternal("staff.manage");
  const tpl = await getTemplate({ zone: "internal", userId: s.userId });
  return (
    <>
      <p className="small back-link"><Link href="/internal/customers">← {t("ctr.textBack")}</Link></p>
      <div className="page-head"><div><h1>{t("ctr.textTitle")}</h1>
        {tpl.updatedAt && <div className="muted small">{t("ctr.textUpdated", { d: formatDateTime(tpl.updatedAt) })}</div>}</div></div>
      <div className="alert warn" role="note">{t("ctr.textLegal")}</div>
      <p className="small muted">{t("ctr.textHint")}</p>
      <TemplateEditor body={tpl.body} />
    </>
  );
}
