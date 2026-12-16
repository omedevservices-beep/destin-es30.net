import Link from "next/link";
import type { Article } from "@/lib/types";
import { articlesPublies, rubriquesPopulaires } from "@/lib/server/contenu";
import { formatDate } from "@/lib/utils";
import SafeImage from "./SafeImage";

/** Petite carte de liste (vignette 80×80 + rubrique en rouge + date + titre). */
function Bloc21({ a }: { a: Article }) {
  return (
    <Link href={`/article/${a.slug}`} className="block-21 group">
      <div className="thumb">
        <SafeImage src={a.image} alt={a.image_alt || a.titre} fallbackLabel={a.badge || "Article"} sizes="80px" className="photo-article w-full h-full object-cover" />
      </div>
      <div className="min-w-0 -mt-1">
        <div className="text-[12px] text-muted flex items-center gap-1.5 flex-wrap mb-1">
          <span className="text-white bg-brand px-[5px] leading-[1.5]">{a.badge || "Article"}</span>
          <span className="inline-flex items-center gap-1">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3" aria-hidden="true">
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M3 10h18M8 3v4M16 3v4" />
            </svg>
            {formatDate(a.publie_le)}
          </span>
        </div>
        <h3 className="titre-une text-[17px] leading-snug line-clamp-3 transition group-hover:text-brand">{a.titre}</h3>
      </div>
    </Link>
  );
}

/**
 * Colonne latérale — disposition du site de référence :
 *  1. Rubriques populaires (avec le nombre d'articles)
 *  2. « Dans la même catégorie » (page article) ou « Récentes publications » (accueil)
 */
export default async function Sidebar({ memaRubrique }: { memaRubrique?: Article[] }) {
  const [rubriquesPop, recentes] = await Promise.all([
    rubriquesPopulaires(8).catch(() => []),
    memaRubrique && memaRubrique.length > 0 ? Promise.resolve([]) : articlesPublies(4).catch(() => []),
  ]);
  // Page article : suite des articles de la même rubrique ; s'il n'y en a plus,
  // repli sur les dernières publications pour ne jamais laisser la colonne vide.
  const memeCategorie = !!memaRubrique && memaRubrique.length > 0;
  const liste = memeCategorie ? memaRubrique! : recentes.slice(0, 4);
  const titreListe = memeCategorie ? "Dans la même catégorie" : "Récentes publications";

  return (
    <aside aria-label="Colonne d'informations">
      {rubriquesPop.length > 0 && (
        <div className="sidebar-box">
          <h2>Rubriques populaires</h2>
          <ul className="categories">
            {rubriquesPop.map((p) => (
              <li key={p.slug}>
                <Link href={`/rubrique/${p.slug}`}>
                  {p.nom} <span>({p.compte})</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}

      {liste.length > 0 && (
        <div className="sidebar-box">
          <h2>{titreListe}</h2>
          {liste.map((a) => (
            <Bloc21 key={a.id} a={a} />
          ))}
        </div>
      )}
    </aside>
  );
}
