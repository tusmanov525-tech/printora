import "./globals.css";
import type { Metadata, Viewport } from "next";
import { t } from "@/i18n";
import { localTestMode, publicDemoActive } from "@/lib/testMode";
import { AntdProvider } from "@/components/AntdProvider";

export const metadata: Metadata = {
  title: "PRINTORA — Kitob buyurtmalari",
  robots: { index: false, follow: false },
  icons: {
    icon: [
      { url: "/brand/favicon.ico", sizes: "any" },
      { url: "/brand/printora-favicon.svg", type: "image/svg+xml" },
    ],
    apple: { url: "/brand/favicon-180.png", sizes: "180x180" },
  },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#111926" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz">
      <body>
        {publicDemoActive()
          ? <div className="test-banner test-mode" role="status"><strong>{t("app.demoSiteOn")}</strong> {t("app.demoSiteDetail")}</div>
          : localTestMode()
          ? <div className="test-banner test-mode" role="status"><strong>{t("app.testModeOn")}</strong> {t("app.testModeDetail")}</div>
          : process.env.NODE_ENV !== "production" && <div className="test-banner">{t("app.testBanner")}</div>}
        <AntdProvider>{children}</AntdProvider>
      </body>
    </html>
  );
}
