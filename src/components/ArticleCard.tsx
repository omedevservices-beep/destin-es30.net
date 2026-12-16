import Link from "next/link";
import type { Article } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import SafeImage from "./SafeImage";

const TYPE_LABEL: Record<string, string> = { fait: "Fait", opinion: "Opinion", analyse: "Analyse" };

/**
 * Carte d'article — deux variantes :
 *  - "grid" : image 250px + badge de rubrique en surimpression (bas à gauche) + titre
 *             (logique reprise du site de référence). Sur mobile (< 640 px), la carte
 *             devient une ligne compacte : vignette 80×80 à gauche, puis rubrique,
 *             date et titre à droite, comme les listes du modèle sur téléphone.
 *  - "row"  : vignette + texte (listes compactes)
 */
export default function ArticleCard({
  article,
  variant = "row",
  showImage = true,
  compact = false,
}: {
  article: Article;
  variant?: "row" | "grid";
  showImage?: boolean;
  /** Variante grille réduite (bloc « À lire aussi » sous un article) */
  compact?: boolean;
}) {
  const badge = article.badge || "";
  const rectifie = !!article.rectifie_le;

  if (variant === "grid") {
    return (
      <Link href={`/article/${article.slug}`} className="group flex gap-3.5 sm:block">
        {/* ---- Image (vignette carrée sur mobile) + badges en surimpression dès la tablette ---- */}
        <div className="relative w-20 h-20 shrink-0 sm:w-auto sm:h-auto">
          <div className={`h-full ${compact ? "sm:h-[160px]" : "sm:h-[250px]"} sm:rounded-md overflow-hidden bg-soft`}>
            <SafeImage
              src={article.image}
              alt={article.image_alt || article.titre}
              fallbackLabel={badge}
              sizes="(max-width: 639px) 80px, (max-width: 1023px) 50vw, 33vw"
              className="photo-article w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          </div>
          <span className="hidden sm:inline absolute bottom-2.5 left-2.5 z-[2] bg-brand text-white text-[13px] font-semibold px-1.5 py-px rounded uppercase">
            {badge}
          </span>
          {article.type_contenu !== "fait" && (
            <span className="hidden sm:inline absolute top-2.5 right-2.5 z-[2] bg-brand-blue text-white text-[11px] font-bold px-2 py-0.5 rounded uppercase">
              {TYPE_LABEL[article.type_contenu]}
            </span>
          )}
          {rectifie && (
            <span className="hidden sm:inline absolute top-2.5 left-2.5 z-[2] bg-amber-800 text-white text-[11px] font-bold px-2 py-0.5 rounded uppercase">
              Rectifié
            </span>
          )}
        </div>

        {/* ---- Mobile : rubrique en rouge + date au-dessus du titre ---- */}
        <div className="min-w-0 -mt-1 sm:mt-3">
          <div className="sm:hidden text-[12px] text-muted flex items-center gap-1.5 flex-wrap mb-1">
            <span className="text-white bg-brand px-[5px] leading-[1.5]">{badge || "Article"}</span>
            <span className="inline-flex items-center gap-1">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3 h-3" aria-hidden="true">
                <rect x="3" y="5" width="18" height="16" rx="2" />
                <path d="M3 10h18M8 3v4M16 3v4" />
              </svg>
              {formatDate(article.publie_le)}
            </span>
            {rectifie && <span className="text-amber-800 font-semibold">· Rectifié</span>}
          </div>
          {/* ---- Titre : 3 lignes au plus sur mobile, 2 sur grand écran ---- */}
          <h3 className={`titre-une text-[17px] line-clamp-3 ${compact ? "" : "sm:text-[20px] sm:line-clamp-2"} leading-snug group-hover:text-brand transition`}>
            {article.titre}
          </h3>
        </div>
      </Link>
    );
  }

  /* ---- variante row (liste compacte) ---- */
  return (
    <Link href={`/article/${article.slug}`} className="group flex gap-4 pb-5 mb-5 border-b border-line last:border-0">
      {showImage && article.image && (
        <div className="relative w-[130px] h-[90px] shrink-0">
          <div className="w-full h-full overflow-hidden bg-soft rounded-sm">
            <SafeImage
              src={article.image}
              alt={article.image_alt || article.titre}
              fallbackLabel={badge}
              sizes="130px"
              className="photo-article w-full h-full object-cover transition-transform duration-500 group-hover:scale-110"
            />
          </div>
          <span className="absolute bottom-1 left-1 z-[2] bg-brand text-white text-[10px] font-semibold px-1 py-px rounded uppercase">
            {badge}
          </span>
        </div>
      )}
      <div className="min-w-0">
        <div className="flex items-center gap-2 flex-wrap mb-1.5">
          {article.type_contenu !== "fait" && (
            <span className="text-[11px] font-bold uppercase tracking-wide text-brand-blue border border-brand-blue/40 px-1.5 py-px rounded-sm">
              {TYPE_LABEL[article.type_contenu]}
            </span>
          )}
          {rectifie && (
            <span className="text-[11px] font-bold uppercase tracking-wide text-amber-800 border border-amber-500 px-1.5 py-px rounded-sm">
              Rectifié
            </span>
          )}
          <span className="text-[12px] text-muted">{formatDate(article.publie_le)}</span>
        </div>
        <h3 className="display text-[16px] leading-snug mb-1 group-hover:text-brand transition">{article.titre}</h3>
        <p className="text-[13.5px] text-muted leading-relaxed line-clamp-2">{article.chapeau}</p>
      </div>
    </Link>
  );
}
