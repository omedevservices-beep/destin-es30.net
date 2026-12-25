import Link from "next/link";
import BandeUne from "@/components/BandeUne";
import Sidebar from "@/components/Sidebar";
import SafeImage from "@/components/SafeImage";
import RubriqueListe from "@/app/rubrique/[slug]/RubriqueListe";
import { articlesPublies } from "@/lib/server/contenu";
import { formatDate, formatHeure } from "@/lib/utils";
import type { Article } from "@/lib/types";

/**
 * Accueil :
 *  ┌──────────────┬──────────────────────────────┐
 *  │  Colonne     │  Fil « À la une » + carrousel │
 *  │  latérale    │  Dernière actualité (grande   │
 *  │  (gauche)    │  image, titre, chapô)         │
 *  ├──────────────┴──────────────────────────────┤
 *  │  Grille 3 colonnes des autres publications  │
 *  └─────────────────────────────────────────────┘
 */
// Accueil régénéré au plus toutes les 60 s (et immédiatement à chaque publication,
// via invaliderContenuPublic) : sans cela il resterait figé à la compilation.
export const revalidate = 60;

/** Dernière actualité mise en avant sous le carrousel, dans l'espace laissé libre
 *  à côté de « Récentes publications » : carte horizontale (image à gauche, texte
 *  à droite) sur tablette et ordinateur, empilée sur mobile. */
function DerniereActualite({ article }: { article: Article }) {
  // Cadre aux proportions de la photo (2026-12-25) : une photo verticale reste
  // verticale au lieu d'être réduite ou coupée dans un cadre 4:3 fixe. Bornes
  // 4:5 à 16:9 pour garder la carte équilibrée ; 4:3 si le format est inconnu.
  const brut = article.image_largeur && article.image_hauteur ? article.image_largeur / article.image_hauteur : 4 / 3;
  const ratio = Math.min(16 / 9, Math.max(4 / 5, brut));
  return (
    <section className="mt-6" aria-labelledby="derniere-actualite">
      <h2 id="derniere-actualite" className="text-[18px] font-bold text-marine mb-4 pb-2 border-b-[3px] border-brand-gold w-fit">
        Dernière actualité
      </h2>
      <article className="grid gap-5 sm:grid-cols-[minmax(0,11fr)_minmax(0,9fr)] items-start">
        <Link href={`/article/${article.slug}`} className="group block" tabIndex={-1} aria-hidden="true">
          <div className="relative overflow-hidden rounded-md bg-soft" style={{ aspectRatio: String(ratio) }}>
            <SafeImage
              src={article.image}
              largeur={article.image_largeur}
              hauteur={article.image_hauteur}
              alt=""
              fallbackLabel={article.badge || "Actualité"}
              sizes="(max-width: 639px) 100vw, 30vw"
              prioritaire /* en haut de page : affichée sans attendre le JavaScript */
              className="photo-article w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
            <span className="cat-tag absolute bottom-3 left-3 z-[2]">{article.badge}</span>
          </div>
        </Link>
        <div className="min-w-0">
          <h3 className="titre-une text-[clamp(1.2rem,2vw,1.5rem)] leading-snug">
            <Link href={`/article/${article.slug}`} className="hover:text-brand transition">
              {article.titre}
            </Link>
          </h3>
          <p className="text-muted text-[13px] mt-2">
            {/* Format demandé (2026-12-25) : la signature d'abord, puis date (avec l'année) et heure */}
            By <span className="text-ink font-medium">{article.auteur}</span> |{" "}
            <time dateTime={article.publie_le}>
              {formatDate(article.publie_le)} | {formatHeure(article.publie_le)}
            </time>
          </p>
          <p className="mt-3 text-[15px] text-ink line-clamp-4">{article.chapeau}</p>
          <Link
            href={`/article/${article.slug}`}
            className="inline-block mt-3 text-[14px] font-semibold text-brand-blue hover:underline underline-offset-4"
            aria-label={`Lire la suite : ${article.titre}`}
          >
            Lire la suite →
          </Link>
        </div>
      </article>
    </section>
  );
}

export default async function HomePage() {
  // Repli gracieux sans base joignable : liste vide → message d'attente.
  const publies = await articlesPublies(120).catch(() => []);
  // La plus récente AVEC image est mise en avant (sinon la plus récente tout court) ;
  // elle est retirée de la grille du dessous pour éviter le doublon.
  const vedette = publies.find((a) => a.image) ?? publies[0];
  const suite = vedette ? publies.filter((a) => a.id !== vedette.id) : [];

  return (
    <div className="max-w-[1180px] mx-auto px-4">
      {/* Titre principal de la page, destiné aux lecteurs d'écran et aux moteurs */}
      <h1 className="sr-only">DESTINÉES30.NET — Presse écrite en ligne, actualité de la RDC et du Kwilu</h1>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-8 pt-6 md:pt-10">
        {/* ---------- Colonne principale (droite sur desktop) ---------- */}
        <div className="lg:order-2 min-w-0">
          <BandeUne />

          {vedette ? (
            <DerniereActualite article={vedette} />
          ) : (
            <div className="py-16 text-center">
              <p className="titre-une text-2xl mb-3">La rédaction prépare ses premiers articles.</p>
              <p className="text-muted">Revenez très prochainement — DESTINÉES30.NET arrive.</p>
            </div>
          )}
        </div>

        {/* ---------- Colonne latérale (gauche sur desktop, dessous sur mobile) ---------- */}
        <div className="lg:order-1 lg:pt-1">
          <Sidebar />
        </div>
      </div>

      {/* ---------- Grille des autres publications ---------- */}
      {suite.length > 0 && (
        <section className="pt-8 pb-6" aria-labelledby="dernieres-publications">
          <h2 id="dernieres-publications" className="text-[18px] font-bold text-marine mb-6 pb-2 border-b-[3px] border-brand-gold w-fit">
            Dernières publications
          </h2>
          <RubriqueListe articles={suite} />
        </section>
      )}
    </div>
  );
}
