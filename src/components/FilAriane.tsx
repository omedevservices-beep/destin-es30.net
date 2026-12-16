import Link from "next/link";

/** Un maillon du fil d'Ariane ; le dernier (page courante) n'a pas de lien. */
export type Maillon = { libelle: string; href?: string };

/**
 * Fil d'Ariane accessible (motif WAI-ARIA « Breadcrumb ») :
 *  - <nav aria-label> + liste ordonnée, page courante marquée aria-current ;
 *  - séparateurs décoratifs masqués aux lecteurs d'écran ;
 *  - données structurées schema.org BreadcrumbList pour les moteurs de recherche
 *    (URL absolues construites depuis NEXT_PUBLIC_SITE_URL).
 * « Accueil » est toujours ajouté en tête.
 */
export default function FilAriane({ maillons, className = "" }: { maillons: Maillon[]; className?: string }) {
  const complet: Maillon[] = [{ libelle: "Accueil", href: "/" }, ...maillons];
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: complet.map((m, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: m.libelle,
      ...(m.href ? { item: `${base}${m.href}` } : {}),
    })),
  };

  return (
    <nav aria-label="Fil d'Ariane" className={`text-[13px] text-muted ${className}`}>
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
        {complet.map((m, i) => {
          const dernier = i === complet.length - 1;
          return (
            <li key={`${m.libelle}-${i}`} className="flex items-center gap-1.5 min-w-0">
              {m.href && !dernier ? (
                <Link href={m.href} className="text-brand-blue hover:underline underline-offset-2">
                  {m.libelle}
                </Link>
              ) : (
                // Page courante : texte tronqué proprement sur mobile
                <span aria-current="page" className="text-ink font-medium line-clamp-1">
                  {m.libelle}
                </span>
              )}
              {!dernier && (
                <span aria-hidden="true" className="text-muted">
                  ›
                </span>
              )}
            </li>
          );
        })}
      </ol>
      {/* Données structurées : JSON sérialisé, « < » échappé contre toute injection HTML */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </nav>
  );
}
