/** Typographic cover used until real cover images are uploaded (file storage is a later step). */
const PALETTE = ["#0679B3", "#2F5597", "#1F7A6D", "#B4532A", "#8A2F5E", "#3E4A61", "#5B6B1E"];
function hue(s: string) { let h = 0; for (const ch of s) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; }
export default function Cover({ title, subject, level, small, large }: { title: string; subject: string; level: string | null; small?: boolean; large?: boolean }) {
  const bg = hue(subject);
  return (
    <div className={`cover${small ? " cover-sm" : ""}${large ? " cover-lg" : ""}`} style={{ background: `linear-gradient(160deg, ${bg} 0%, ${bg}dd 60%, #00000033 100%)` }} aria-hidden>
      <span className="c-spine" />
      <div className="c-subject">{subject}{level ? ` · ${level}` : ""}</div>
      <div className="c-title">{title.replace(/\s*\(TEST\)$/, "")}</div>
      <div className="c-brand">PRINTORA</div>
    </div>
  );
}
