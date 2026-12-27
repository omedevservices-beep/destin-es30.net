import type { Metadata } from "next";
import { headers } from "next/headers";
import { after } from "next/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { articleParSlug, commentairesApprouves, memesRubrique, rubriqueParSlug } from "@/lib/server/contenu";
import { formatDate, formatHeure } from "@/lib/utils";
import PhotosArticle from "@/components/PhotosArticle";
import CorpsArticle from "@/components/CorpsArticle";
import { photosPlacees, type PhotoArticle } from "@/lib/corps-article";
import ShareButtons from "@/components/ShareButtons";
import Sidebar from "@/components/Sidebar";
import BandeUne from "@/components/BandeUne";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";
import ArticleComments from "./ArticleComments";
import CompteurVue from "./CompteurVue";
import { jetonVue } from "@/lib/server/vues";
import { jetonCommentaire } from "@/lib/server/commentaires";
import { SIGNATURE_STRUCTUREE, TELEPHONE_REDACTION } from "@/lib/signature";
import { APERCU_HAUTEUR, APERCU_LARGEUR, photoTraitable, versionPhoto } from "@/lib/server/apercu-partage";
import { horizontaleEnCache, PHOTO_HAUTEUR, PHOTO_LARGEUR, photoEnCache, robotApercu, robotHorizontal, versionCarte, versionPhotoPartage } from "@/lib/server/carte-partage";

type Params = { params: Promise<{ slug: string }> };

// Libellés du type de contenu (la distinction fait / opinion / analyse est
// une exigence de la charte éditoriale).
const TYPE_LABEL: Record<string, string> = { fait: "Fait", opinion: "Opinion", analyse: "Analyse" };


/** Description courte pour les aperçus : 200 caractères au plus, coupée entre deux mots. */
function descriptionPartage(texte: string): string {
  const t = texte.replace(/\s+/g, " ").trim();
  if (t.length <= 200) return t;
  return t.slice(0, 199).replace(/\s+\S*$/, "") + "…";
}

/**
 * Métadonnées de partage, rendues par le SERVEUR dans le HTML initial (les
 * robots de WhatsApp, Facebook et X n'exécutent pas le JavaScript).
 *
 * Correctif du 2026-12-25 :
 *  - og:image / twitter:image pointent vers /apercu/<slug>.jpg : copie JPEG
 *    1200 × 630 de moins de 300 Ko fabriquée à partir de la VRAIE photo à la
 *    une (avant : le WebP d'origine, parfois > 300 Ko ou en portrait, que
 *    WhatsApp ignorait) ; dimensions et type déclarés ;
 *  - og:url, og:site_name et og:locale sont répétés ici : le bloc openGraph
 *    d'une page REMPLACE celui du layout (Next.js ne fusionne pas), ils
 *    disparaissaient donc des articles ;
 *  - depuis le 2026-12-27, og:image est la photo seule en 4:3, 1200 × 900
 *    (<slug>.photo.jpg), que WhatsApp affiche en grand ; Facebook, LinkedIn et
 *    X, dont le cadre est horizontal, gardent la version 1200 × 630 ;
 *  - la photo à la une reste la seule image d'aperçu, même si l'article a
 *    2 à 4 photos (la galerie du corps n'est pas utilisée).
 */
export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const a = await articleParSlug(slug);
  if (!a) return { title: "Article introuvable" };
  const description = descriptionPartage(a.meta_description || a.chapeau);
  const url = `/article/${a.slug}`;
  // Version de l'image = empreinte de la photo : nouvelle photo → nouvelle adresse → cache WhatsApp rafraîchi
  const image = {
    url: `/apercu/${a.slug}.jpg?v=${versionPhoto(a.image || "banniere")}`,
    width: APERCU_LARGEUR,
    height: APERCU_HAUTEUR,
    type: "image/jpeg",
    alt: a.image_alt && a.image_alt.length >= 8 ? a.image_alt : a.titre,
  };
  // Photo seule en 4:3, affichée en grand par WhatsApp (sans photo : bannière horizontale)
  const photo43 = a.image && photoTraitable(a.image) ? a.image : null;
  const photo = photo43
    ? { ...image, url: `/apercu/${a.slug}.photo.jpg?v=${versionPhotoPartage(photo43)}`, width: PHOTO_LARGEUR, height: PHOTO_HAUTEUR }
    : image;
  const agent = (await headers()).get("user-agent") ?? "";
  const horizontal = robotHorizontal(agent);
  if (photo43) {
    // Robot : l'image qu'il va demander se prépare pendant l'envoi de la page.
    // Lecteur : après l'envoi, pour qu'elle soit prête s'il partage le lien.
    const preparer = () => (horizontal ? horizontaleEnCache(a.slug, photo43) : photoEnCache(a.slug, photo43)).then(() => {}, () => {});
    if (robotApercu(agent)) void preparer();
    else after(preparer);
  }
  return {
    title: a.titre,
    description,
    alternates: { canonical: url },
    openGraph: {
      title: a.titre,
      description,
      url,
      siteName: "DESTINÉES30.NET",
      locale: "fr_FR",
      type: "article",
      publishedTime: a.publie_le,
      images: [horizontal ? image : photo],
    },
    twitter: {
      card: "summary_large_image",
      title: a.titre,
      description,
      images: [{ url: image.url, alt: image.alt }],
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
  // Photos de tête : la photo à la une (photo 1), puis les photos 2 à 4 que la
  // rédaction n'a pas placées dans le texte (4 photos au plus par article).
  const placees = photosPlacees(article.blocs);
  const photosTete: PhotoArticle[] = [
    ...(article.image
      ? [{ url: article.image, alt: article.image_alt || article.titre, legende: article.image_legende, credit: article.image_credit, largeur: article.image_largeur, hauteur: article.image_hauteur }]
      : []),
    ...article.photos.filter((_, i) => !placees.has(i + 2)),
  ];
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
    // Toutes les photos de l'article (référencement : Google Actualités en choisit une)
    ...(photosTete.length || article.photos.length ? { image: [...new Set([...(article.image ? [article.image] : []), ...article.photos.map((p) => p.url)])] } : {}),
    // Signature publique : la rédaction (organisation), jamais un compte individuel
    // Tribune / opinion signée : l'auteur est une personne ; sinon la rédaction
    author: article.signature
      ? { "@type": "Person", name: article.signature.nom, ...(article.signature.fonction ? { jobTitle: article.signature.fonction } : {}) }
      : { "@type": "Organization", name: SIGNATURE_STRUCTUREE },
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
                {/* Présentation unique (décision du 2026-12-25) : « By Rédaction | 25 Déc 2026 | 08:17 »,
                    dans cet ordre, avec la date et l'heure réelles de publication. */}
                <span>
                  By {article.auteur} |{" "}
                  <time dateTime={article.publie_le}>
                    {formatDate(article.publie_le)} | {formatHeure(article.publie_le)}
                  </time>
                  {/* Localisation éditoriale éventuelle, après l'heure : « … | 08:17 | KINSHASA » */}
                  {article.lieu && <> | <strong className="font-semibold uppercase">{article.lieu}</strong></>}
                </span>
                {article.type_contenu !== "fait" && (
                  <span className="text-[11px] font-bold uppercase tracking-wide text-brand-blue border border-brand-blue/40 px-1.5 py-px rounded-sm">
                    {TYPE_LABEL[article.type_contenu]}
                  </span>
                )}
              </div>
            </header>
          </Reveal>

          {/* ---- Photos en tête d'article : photo à la une + photos non placées dans le texte ---- */}
          {photosTete.length > 0 && (
            <Reveal>
              <PhotosArticle photos={photosTete} badge={badge} />
            </Reveal>
          )}

          {/* ---- Corps ---- */}
          <Reveal className="post-content font-serif text-ink text-[19px] leading-[1.85]">
            <p className="font-bold italic mb-6">{article.chapeau}</p>
            {/* Paragraphes, citations et photos placées, dans l'ordre de la rédaction */}
            <CorpsArticle blocs={article.blocs} photos={article.photos} badge={badge} />
            {article.signature ? (
              <>
                {/* Signature institutionnelle de l'auteur (tribune / opinion) */}
                <p className="signature-article font-sans mt-10 pt-5 border-t border-line text-[17px] leading-snug">
                  <strong className="font-extrabold text-ink">{article.signature.nom}</strong>
                  {article.signature.fonction && <span className="text-muted"> — {article.signature.fonction}</span>}
                </p>
                {article.type_contenu === "opinion" && (
                  <p className="font-sans mt-4 text-[13px] italic text-muted">
                    Tribune : les opinions exprimées dans ce texte n’engagent que leur auteur.
                  </p>
                )}
              </>
            ) : (
              // Fin d'un article de la rédaction : « Rédaction : +243822909799 » (2026-12-25),
              // numéro cliquable pour appeler depuis un téléphone.
              <p className="font-bold italic mt-8">
                {article.auteur} :{" "}
                <a href={`tel:${TELEPHONE_REDACTION}`} className="hover:text-brand underline-offset-4 hover:underline">
                  {TELEPHONE_REDACTION}
                </a>
              </p>
            )}

            {article.rectifie_le && (
              <p role="note" className="mt-6 font-sans text-[13.5px] leading-relaxed bg-amber-50 border border-amber-300 text-amber-900 px-3.5 py-2.5 rounded">
                <span aria-hidden="true">⚠️ </span>Cet article a été rectifié le{" "}
                <time dateTime={article.rectifie_le}>{formatDate(article.rectifie_le)}</time> conformément à la charte
                éditoriale (article 4).
              </p>
            )}
          </Reveal>

          {/* ---- Partage ---- */}
          <ShareButtons titre={article.titre} visuel={`/apercu/${article.slug}.vertical.jpg?v=${versionCarte(article)}`} />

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
