"use client";
// Calendar date field (Ant Design DatePicker), a drop-in for <input type="date"> (PO 23.11.2026).
// Values stay "YYYY-MM-DD" strings, exactly like the native input, so forms and APIs are unchanged;
// the user sees DD.MM.YYYY. With `name`, a hidden input carries the value in plain GET/POST forms.
import { DatePicker } from "antd";
import dayjs from "dayjs";
import { useState } from "react";

const ISO = "YYYY-MM-DD";

type Props = {
  id?: string;
  name?: string;
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  min?: string;
  max?: string;
  "aria-label"?: string;
  "aria-invalid"?: boolean;
};

export function DateField({ id, name, value, defaultValue, onChange, min, max, ...aria }: Props) {
  const [inner, setInner] = useState(defaultValue ?? "");
  const current = value !== undefined ? value : inner;
  const parsed = current ? dayjs(current) : null;
  const lo = min ? dayjs(min) : null;
  const hi = max ? dayjs(max) : null;
  return (
    <>
      <DatePicker
        id={id}
        className="date-field"
        value={parsed && parsed.isValid() ? parsed : null}
        format="DD.MM.YYYY"
        aria-label={aria["aria-label"]}
        aria-invalid={aria["aria-invalid"] || undefined}
        status={aria["aria-invalid"] ? "error" : undefined}
        disabledDate={(d) => (lo ? d.isBefore(lo, "day") : false) || (hi ? d.isAfter(hi, "day") : false)}
        onChange={(d) => {
          const s = d ? d.format(ISO) : "";
          if (value === undefined) setInner(s);
          onChange?.(s);
        }}
      />
      {name && <input type="hidden" name={name} value={current} />}
    </>
  );
}
