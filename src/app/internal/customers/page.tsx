import Link from "next/link";
import { requireInternal } from "@/lib/auth/server";
import { hasPermission } from "@/lib/auth/permissions";
import { listCustomers } from "@/lib/services/customers";
import { t } from "@/i18n";
import { formatDate } from "@/lib/date";
import { formatUZS } from "@/lib/money";
import { formatPhone } from "@/lib/phone";
import CustomerForm from "./CustomerForm";
import SignupRequests from "./SignupRequests";
import { listSignupRequests } from "@/lib/services/signup";
import { localTestMode } from "@/lib/testMode";

export const dynamic = "force-dynamic";
export default async function CustomersPage() {
  const s = await requireInternal("customers.view");
  const rows = await listCustomers({ zone: "internal", userId: s.userId });
  const canRegister = hasPermission(s, "customers.register");
  const requests = await listSignupRequests({ zone: "internal", userId: s.userId }); // 040: sign-up requests from the site
  return (
    <>
      <div className="page-head"><div><h1>{t("customers.title")}</h1><div className="muted small">{rows.length}</div></div></div>
      <SignupRequests rows={requests} canDecide={canRegister} />
      <div className="split">
        <div className="table-wrap">
          {rows.length === 0 ? <p className="muted" style={{ padding: 16 }}>{t("customers.empty")}</p> : (
            <table className="stack stack-title">
              <thead><tr><th>{t("customers.fields.orgName")}</th><th>{t("admin.customers.phone")}</th><th className="num">{t("admin.customers.orders")}</th><th className="num">{t("admin.customers.purchases")}</th><th>{t("admin.customers.last")}</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="clickable">
                    <td data-label={t("customers.fields.orgName")}>
                      <Link href={`/internal/customers/${r.id}`}><strong>{r.name}</strong></Link> {r.isTest && <span className="badge test">{t("books.test")}</span>}
                      <div className="small muted"><code className="prefix">{r.orderPrefix}</code> {t(`admin.customers.types.${r.orgType}`)}{r.owners ? ` · ${r.owners.split(" · ")[0]}` : ""}</div>
                    </td>
                    <td data-label={t("admin.customers.phone")} className="small nowrap">{r.phone ? formatPhone(r.phone) : "—"}</td>
                    <td data-label={t("admin.customers.orders")} className="num">{r.orders}</td>
                    <td data-label={t("admin.customers.purchases")} className="num"><strong>{formatUZS(r.purchasesTiyin)}</strong></td>
                    <td data-label={t("admin.customers.last")} className="small muted nowrap">{r.lastOrderAt ? formatDate(r.lastOrderAt) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        {canRegister && (
          <div className="card">
            <h2>{t("customers.add")}</h2>
            {/* PO 2026-11-09: no "test" checkbox — the server decides; the user is told clearly which mode is on */}
            {localTestMode()
              ? <div className="alert dev" role="status"><strong>{t("app.testModeOn")}</strong> {t("app.testModeDetail")}</div>
              : <div className="alert info" role="status">{t("app.testModeOff")}</div>}
            <CustomerForm />
          </div>
        )}
      </div>
    </>
  );
}
