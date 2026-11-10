"use client";
import { callApi } from "./api";
import { t } from "@/i18n";
export default function LogoutButton() {
  return (
    <button className="btn ghost" onClick={async () => { await callApi("/api/v1/auth/logout", {}); window.location.href = "/login"; }}>
      {t("nav.logout")}
    </button>
  );
}
