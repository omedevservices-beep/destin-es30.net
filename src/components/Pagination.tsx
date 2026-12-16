"use client";

/** Liste des numéros à afficher : 1 … autour de la page courante … dernière. */
function numeros(page: number, total: number): (number | "…")[] {
  if (total <= 10) return Array.from({ length: total }, (_, i) => i + 1);
  const res: (number | "…")[] = [];
  const debut = Math.max(1, Math.min(page - 4, total - 9));
  const fin = Math.min(total, debut + 9);
  if (debut > 1) res.push(1, "…");
  for (let p = debut; p <= fin; p++) res.push(p);
  if (fin < total - 1) res.push("…");
  if (fin < total) res.push(total);
  return res;
}

/** Pagination — style du site de référence (‹ 1 2 3 … ›, page active en rouge). */
export default function Pagination({
  page,
  totalPages,
  onChange,
}: {
  page: number;
  totalPages: number;
  onChange: (p: number) => void;
}) {
  if (totalPages <= 1) return null;
  const aller = (p: number) => {
    onChange(p);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  return (
    <nav className="mt-10 mb-4" aria-label="Pagination">
      <ul className="pagination">
        <li className={page === 1 ? "disabled" : ""}>
          <button className="page-link" disabled={page === 1} onClick={() => aller(page - 1)} aria-label="Précédent">
            ‹
          </button>
        </li>
        {numeros(page, totalPages).map((p, i) =>
          p === "…" ? (
            <li key={`e${i}`} className="disabled">
              <span className="page-link">…</span>
            </li>
          ) : (
            <li key={p} className={p === page ? "active" : ""}>
              <button className="page-link" onClick={() => aller(p)} aria-current={p === page ? "page" : undefined}>
                {p}
              </button>
            </li>
          ),
        )}
        <li className={page === totalPages ? "disabled" : ""}>
          <button className="page-link" disabled={page === totalPages} onClick={() => aller(page + 1)} aria-label="Suivant">
            ›
          </button>
        </li>
      </ul>
    </nav>
  );
}
