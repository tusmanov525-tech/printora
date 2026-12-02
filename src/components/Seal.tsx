/** PO 13.11.2026: a stamp-like mark with PRINTORA instead of the empty "M.O‘." circle (invoice, 070 contract). */
export default function Seal({ id }: { id: string }) {
  return (
    <svg className="inv-seal" viewBox="0 0 120 120" role="img" aria-label="PRINTORA">
      <defs><path id={id} d="M60,60 m-45,0 a45,45 0 1,1 90,0 a45,45 0 1,1 -90,0" /></defs>
      <circle cx="60" cy="60" r="57" fill="none" stroke="currentColor" strokeWidth="3" />
      <circle cx="60" cy="60" r="35" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <text fontSize="11.5" fontWeight="700" letterSpacing="1.6" fill="currentColor"><textPath href={`#${id}`}>★ PRINTORA ★ NAMANGAN SHAHRI ★</textPath></text>
      <text x="60" y="58" textAnchor="middle" fontSize="11.5" fontWeight="900" fill="currentColor">PRINTORA</text>
      <text x="60" y="72" textAnchor="middle" fontSize="7" fontWeight="700" fill="currentColor" letterSpacing="1">NASHRIYOT</text>
    </svg>
  );
}
