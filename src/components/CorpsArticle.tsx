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
 * citations encadrées et photos placées dans le texte (marqueur [photo N]).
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
        if (b.type === "paragraphe") {
          return (
            <p key={i} className="mb-6">
              {b.texte}
            </p>
          );
        }
        if (b.type === "citation") return <Citation key={i} texte={b.texte} auteur={b.auteur} fonction={b.fonction} />;
        const photo = photos[b.numero - 2];
        if (!photo) return null;
        return (
          <div key={i} className="my-8 font-sans not-italic">
            <CadrePhoto photo={photo} ratio="aspect-[3/2]" sizes="(max-width: 1023px) 100vw, 66vw" badge={badge} />
          </div>
        );
      })}
    </>
  );
}
