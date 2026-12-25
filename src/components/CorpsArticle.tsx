import { CadrePhoto } from "./PhotosArticle";
import type { BlocArticle, PhotoArticle } from "@/lib/corps-article";

/**
 * Citation encadrée, dans le flux de lecture (charte graphique Destinées30) :
 * fond gris très clair, filet rouge à gauche, guillemets décoratifs rouges,
 * texte en italique, coins arrondis ; nom et fonction de la personne citée
 * sous la déclaration lorsqu'ils sont connus.
 */
export function Citation({ texte, auteur, fonction }: { texte: string; auteur?: string; fonction?: string }) {
  return (
    <figure className="citation-article relative my-8 rounded-[18px] border-l-[6px] border-brand bg-[#f2f3f5] px-7 sm:px-10 pt-7 pb-6">
      {/* Guillemets décoratifs rouges (haut gauche, bas droite) */}
      <span aria-hidden="true" className="absolute left-3 top-0.5 font-display not-italic text-[44px] leading-none text-brand">“</span>
      <blockquote className="italic text-ink/85 text-[18px] sm:text-[19px] leading-[1.7]">
        <p>« {texte} »</p>
      </blockquote>
      {(auteur || fonction) && (
        <figcaption className="mt-3 font-sans not-italic text-[14px] leading-snug text-muted">
          — {auteur && <strong className="font-semibold text-ink">{auteur}</strong>}
          {auteur && fonction ? ", " : ""}
          {fonction}
        </figcaption>
      )}
      <span aria-hidden="true" className="absolute right-4 -bottom-3 font-display not-italic text-[44px] leading-none text-brand">”</span>
    </figure>
  );
}

/**
 * Corps de l'article dans l'ordre écrit par la rédaction : paragraphes,
 * citations encadrées, photos placées dans le texte (marqueur [photo N]),
 * intertitres, listes à puces, séparations et textes en exergue (tribunes).
 */
export default function CorpsArticle({
  blocs,
  photos,
  badge,
}: {
  blocs: BlocArticle[];
  photos: PhotoArticle[];
  badge: string;
}) {
  return (
    <>
      {blocs.map((b, i) => {
        if (b.type === "paragraphe" && !b.emphase) {
          return (
            <p key={i} className="mb-6">
              {b.texte}
            </p>
          );
        }
        if (b.type === "citation") return <Citation key={i} texte={b.texte} auteur={b.auteur} fonction={b.fonction} />;
        if (b.type === "intertitre") {
          // Intertitre : sans-serif gras, filet rouge (charte), bien détaché du texte
          return (
            <h2 key={i} className="intertitre-article font-sans font-extrabold text-ink text-[20px] sm:text-[23px] leading-snug mt-12 mb-5 pl-4 border-l-4 border-brand">
              {b.texte}
            </h2>
          );
        }
        if (b.type === "liste") {
          return (
            <ul key={i} className="mb-7 pl-6 space-y-3 list-disc marker:text-brand">
              {b.elements.map((e, k) => <li key={k} className="pl-1">{e}</li>)}
            </ul>
          );
        }
        if (b.type === "separateur") {
          // Séparation entre deux parties : filet discret et trois points rouges
          return (
            <div key={i} role="separator" aria-hidden="true" className="separateur-article my-12 flex items-center gap-4">
              <span className="h-px flex-1 bg-line" />
              <span className="font-sans text-brand tracking-[0.5em] text-[13px]">•••</span>
              <span className="h-px flex-1 bg-line" />
            </div>
          );
        }
        if (b.type === "paragraphe" && b.emphase) {
          // Texte en exergue (slogan, appel final) : sans-serif gras, couleur marine
          return (
            <p key={i} className="exergue-article mb-4 font-sans font-extrabold text-marine text-[17px] sm:text-[18px] leading-snug tracking-wide">
              {b.texte}
            </p>
          );
        }
        if (b.type !== "photo") return null;
        const photo = photos[b.numero - 2];
        if (!photo) return null;
        return (
          <div key={i} className="my-8 font-sans not-italic">
            <CadrePhoto photo={photo} sizes="(max-width: 1023px) 100vw, 66vw" badge={badge} hauteurMax="max-h-[78vh]" />
          </div>
        );
      })}
    </>
  );
}
