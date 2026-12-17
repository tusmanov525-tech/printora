/** 074: «12,4 MB» — sizes for people (1 KB = 1024 bytes). */
export function formatBytes(n: number): string {
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = Math.max(0, n);
  let i = 0;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  const s = i === 0 ? String(Math.round(v)) : v.toFixed(v >= 100 ? 0 : 1);
  return `${s.replace(".", ",")} ${u[i]}`;
}
