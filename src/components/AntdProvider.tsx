"use client";
// Ant Design (MIT licence) for the calendar and future rich controls — PO 23.11.2026: "Ant Design'dan ilhom ol".
// Theme tokens follow the PRINTORA colours in globals.css (brand/README.md), so antd parts look like the rest.
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { ConfigProvider } from "antd";
import uzUZ from "antd/locale/uz_UZ";
import dayjs from "dayjs";
import "dayjs/locale/uz-latn";

dayjs.locale("uz-latn");

const theme = {
  token: {
    colorPrimary: "#0679b3",
    colorError: "#b42318",
    colorSuccess: "#18794e",
    colorText: "#111926",
    colorTextSecondary: "#5b6577",
    colorBorder: "#dfe4eb",
    borderRadius: 10,
    controlHeight: 42,
    fontSize: 15,
    fontFamily: 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
};

export function AntdProvider({ children }: { children: React.ReactNode }) {
  return (
    <AntdRegistry>
      <ConfigProvider locale={uzUZ} theme={theme}>{children}</ConfigProvider>
    </AntdRegistry>
  );
}
