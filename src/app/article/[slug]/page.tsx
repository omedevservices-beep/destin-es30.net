import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { articleParSlug, commentairesApprouves, memesRubrique, rubriqueParSlug } from "@/lib/server/contenu";
import { formatDate, formatHeure } from "@/lib/utils";
import SafeImage from "@/components/SafeImage";
import ShareButtons from "@/components/ShareButtons";
import Sidebar from "@/components/Sidebar";
import BandeUne from "@/components/BandeUne";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";
import ArticleComments from "./ArticleComments";
import CompteurVue from "./CompteurVue";
import { jetonVue } from "@/lib/server/vues";
import { jetonCommentaire } from "@/lib/server/commentaires";
import { SIGNATURE_STRUCTUREE } from "@/lib/signature";

type Params = { params: Promise<{ slug: string }> };

// Libellés du type de contenu (la distinction fait / opinion / analyse est
// une exigence de la charte éditoriale).
const TYPE_LABEL: Record<string, string> = { fait: "Fait", opinion: "Opinion", analyse: "Analyse" };


export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const a = await articleParSlug(slug);
  if (!a) return { title: "Article introuvable" };
  const description = a.meta_description || a.chapeau.slice(0, 160);
  return {
    title: a.titre,
    description,
    alternates: { canonical: `/article/${a.slug}` },
    openGraph: {
      title: a.titre,
      description,
      type: "article",
      publishedTime: a.publie_le,
      ...(a.image ? { images: [{ url: a.image, alt: a.image_alt || a.titre }] } : {}),
    },
  };
}

export default async function ArticlePage({ params }: Params) {
  const { slug } = await params;
  const article = await articleParSlug(slug);
  if (!article || article.statut !== "publie") notFound();

  const [rub, memes, commentaires] = await Promise.all([
    rubriqueParSlug(article.rubrique),
    memesRubrique(article.rubrique, article.slug, 10),
    commentairesApprouves(article.slug),
  ]);
  const nomRubrique = rub?.nom || article.badge || "Article";
  const badge = article.badge || nomRubrique;
  // Jeton signé de lecture : la vue ne comptera qu'après 5 s sur cette page
  const vue = jetonVue(article.slug);
  // Jeton du formulaire de commentaire (visiteurs sans compte : anti-robots)
  const formulaire = jetonCommentaire(article.slug);

  // Données structurées schema.org NewsArticle (référencement Google Actualités)
  const base = (process.env.NEXT_PUBLIC_SITE_URL || "").replace(/\/$/, "");
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "NewsArticle",
    headline: article.titre,
    description: article.meta_description || article.chapeau,
    datePublished: article.publie_le,
    ...(article.rectifie_le ? { dateModified: article.rectifie_le } : {}),
    ...(article.image ? { image: [article.image] } : {}),
    // Signature publique : la rédaction (organisation), jamais un compte individuel
    author: { "@type": "Organization", name: SIGNATURE_STRUCTUREE },
    publisher: { "@type": "NewsMediaOrganization", name: "DESTINÉES30.NET", url: base || undefined },
    mainEntityOfPage: `${base}/article/${article.slug}`,
    articleSection: nomRubrique,
    inLanguage: "fr",
  };

  return (
    <div className="max-w-[1180px] mx-auto px-4">
      <FilAriane
        className="pt-5"
        maillons={[
          { libelle: nomRubrique, href: `/rubrique/${article.rubrique}` },
          { libelle: article.titre },
        ]}
      />
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-8 pt-4 md:pt-6 pb-2">
        {/* Article — colonne droite sur desktop (order) */}
        <article className="lg:order-2 min-w-0" aria-labelledby="titre-article">
          <BandeUne />

          {/* ---- En-tête : rubrique, titre, métadonnées ---- */}
          <Reveal>
            <header>
              <p className="mt-4 mb-2">
                <Link href={`/rubrique/${article.rubrique}`} className="cat-tag">
                  {badge}
                </Link>
              </p>
              <h1 id="titre-article" className="titre-une text-[30px] sm:text-[34px] lg:text-[40px] leading-[1.15] tracking-[-0.01em] border-b border-line mb-5 pb-5">
                {article.titre}
              </h1>
              <div className="text-muted text-[15px] mb-6 flex items-center gap-x-2 gap-y-1 flex-wrap">
                {/* Icône de personne pleine, comme le modèle */}
                <svg viewBox="0 0 24 24" fill="currentColor" className="w-[15px] h-[15px] shrink-0" aria-hidden="true">
                  <circle cx="12" cy="7.5" r="4.5" />
                  <path d="M3 22c0-5 4-8 9-8s9 3 9 8z" />
                </svg>
                {/* Présentation demandée (2026-12-25) : « Le 25 Déc 2026 | 08:17 | By Rédaction »,
                    avec la date et l'heure réelles de publication de l'article. */}
                <span>
                  Le{" "}
                  <time dateTime={article.publie_le}>
                    {formatDate(article.publie_le)} | {formatHeure(article.publie_le)}
                  </time>{" "}
                  | By {article.auteur}
                </span>
                {article.type_contenu !== "fait" && (
                  <span className="text-[11px] font-bold uppercase tracking-wide text-brand-blue border border-brand-blue/40 px-1.5 py-px rounded-sm">
                    {TYPE_LABEL[article.type_contenu]}
                  </span>
                )}
              </div>
            </header>
          </Reveal>

          {/* ---- Image à la une ---- */}
          {article.image && (
            <Reveal>
              {/* Cadre 3:2 identique pour toutes les photos (une photo en hauteur ne prend plus
                  tout l'écran) ; recadrage ancré en haut pour garder les visages (.photo-article) */}
              <figure className="mb-6 overflow-hidden rounded-md bg-soft">
                <SafeImage src={article.image} alt={article.image_alt || article.titre} fallbackLabel={badge} prioritaire sizes="(max-width: 1023px) 100vw, 66vw" className="photo-article block w-full aspect-[3/2] object-cover" />
                {(article.image_legende || article.image_credit) && (
                  <figcaption className="px-3 py-2 text-xs text-muted">
                    {article.image_legende}{article.image_legende && article.image_credit ? " · " : ""}{article.image_credit ? `Crédit : ${article.image_credit}` : ""}
                  </figcaption>
                )}
              </figure>
            </Reveal>
          )}

          {/* ---- Corps ---- */}
          <Reveal className="post-content font-serif text-ink text-[19px] leading-[1.85]">
            <p className="font-bold italic mb-6">{article.chapeau}</p>
            {article.contenu.map((p, i) => (
              <p key={i} className="mb-6">
                {p}
              </p>
            ))}
            {article.citation && (
              <blockquote className="relative my-8 rounded-[22px] border-l-[6px] border-brand bg-[#f2f3f5] px-10 py-7 text-center italic text-muted">
                {/* Guillemets décoratifs rouges (haut gauche, bas droite) */}
                <span aria-hidden="true" className="absolute left-4 top-1 font-display not-italic text-[42px] leading-none text-brand">“</span>
                <p>« {article.citation} »</p>
                <span aria-hidden="true" className="absolute right-4 -bottom-3 font-display not-italic text-[42px] leading-none text-brand">”</span>
              </blockquote>
            )}
            <p className="font-bold italic mt-8">{article.auteur}</p>

            {article.rectifie_le && (
              <p role="note" className="mt-6 font-sans text-[13.5px] leading-relaxed bg-amber-50 border border-amber-300 text-amber-900 px-3.5 py-2.5 rounded">
                <span aria-hidden="true">⚠️ </span>Cet article a été rectifié le{" "}
                <time dateTime={article.rectifie_le}>{formatDate(article.rectifie_le)}</time> conformément à la charte
                éditoriale (article 4).
              </p>
            )}
          </Reveal>

          {/* ---- Partage ---- */}
          <ShareButtons titre={article.titre} />

        </article>

        {/* ---- Colonne latérale — à GAUCHE sur desktop, sous l'article sur mobile ---- */}
        <div className="pt-1 lg:order-1 lg:row-span-2">
          <Sidebar memaRubrique={memes} />
        </div>

        {/* ---- Commentaires : après la colonne latérale sur mobile (comme le modèle :
             partage puis rubriques), sous l'article dans la colonne principale sur ordinateur ---- */}
        <div className="min-w-0 lg:order-3 lg:col-start-2">
          <ArticleComments slug={article.slug} initiaux={commentaires} jeton={formulaire?.jeton ?? null} t={formulaire?.t ?? null} />
          {vue && <CompteurVue slug={article.slug} jeton={vue.jeton} t={vue.t} />}
        </div>
      </div>

      {/* Données structurées : « < » échappé contre toute injection HTML */}
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />
    </div>
  );
}
