/** dd.mm.yyyy and dd.mm.yyyy hh:mm in Asia/Tashkent. */
const fmt = (d: Date | string, withTime: boolean) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Tashkent", day: "2-digit", month: "2-digit", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}) })
    .formatToParts(new Date(d)).reduce<Record<string, string>>((a, x) => ({ ...a, [x.type]: x.value }), {});
  return `${p.day}.${p.month}.${p.year}` + (withTime ? ` ${p.hour}:${p.minute}` : "");
};
export const formatDate = (d: Date | string) => fmt(d, false);
export const formatDateTime = (d: Date | string) => fmt(d, true);
