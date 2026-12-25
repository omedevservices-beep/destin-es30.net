import SafeImage from "./SafeImage";
import type { PhotoArticle } from "@/lib/corps-article";

/** Légende et crédit d'une photo (« Légende · Crédit : … »). */
function Legende({ legende, credit }: { legende?: string; credit?: string }) {
  if (!legende && !credit) return null;
  return (
    <figcaption className="px-1 pt-1.5 text-xs text-muted leading-snug">
      {legende}
      {legende && credit ? " · " : ""}
      {credit ? `Crédit : ${credit}` : ""}
    </figcaption>
  );
}

/**
 * Une photo dans son cadre, coins arrondis.
 *  - ratio donné (ex. « aspect-[3/2] ») : cadre à proportions fixes, recadrage
 *    « cover » ancré en haut (compositions en tête d'article) ;
 *  - ratio null : proportions NATURELLES de la photo, sans aucun recadrage
 *    (photo placée dans le texte : un portrait reste un portrait), hauteur
 *    limitée à l'écran pour qu'une photo très haute ne masque pas la lecture.
 */
export function CadrePhoto({
  photo,
  ratio,
  prioritaire = false,
  sizes,
  badge,
}: {
  photo: PhotoArticle;
  ratio: string | null;
  prioritaire?: boolean;
  sizes: string;
  badge: string;
}) {
  return (
    <figure className="min-w-0">
      <div className={`overflow-hidden rounded-md bg-soft ${ratio ?? ""}`}>
        <SafeImage
          src={photo.url}
          alt={photo.alt}
          fallbackLabel={badge}
          prioritaire={prioritaire}
          sizes={sizes}
          className={
            ratio
              ? "photo-article block w-full h-full object-cover"
              : "photo-article photo-naturelle block w-auto max-w-full h-auto max-h-[78vh] object-contain mx-auto"
          }
        />
      </div>
      <Legende legende={photo.legende} credit={photo.credit} />
    </figure>
  );
}

/**
 * Composition photographique en tête d'article : la photo à la une et les
 * photos supplémentaires qui ne sont pas placées dans le texte.
 *  - 1 photo  : image principale seule (présentation historique, 3:2) ;
 *  - 2 photos : deux photos côte à côte, de même taille (composition équilibrée) ;
 *  - 3 photos : principale en grand, deux photos en dessous ;
 *  - 4 photos : principale en grand, galerie de trois photos en dessous.
 * Aucune image n'est étirée : cadres à proportions fixes, recadrage « cover ».
 */
export default function PhotosArticle({ photos, badge }: { photos: PhotoArticle[]; badge: string }) {
  if (!photos.length) return null;
  const [principale, ...autres] = photos;

  if (photos.length === 2) {
    return (
      <div className="mb-6 grid grid-cols-2 gap-2 sm:gap-3">
        {photos.map((p, i) => (
          <CadrePhoto key={p.url + i} photo={p} ratio="aspect-[4/3]" prioritaire={i === 0} sizes="(max-width: 1023px) 50vw, 33vw" badge={badge} />
        ))}
      </div>
    );
  }

  return (
    <div className="mb-6 space-y-2 sm:space-y-3">
      <CadrePhoto photo={principale} ratio="aspect-[3/2]" prioritaire sizes="(max-width: 1023px) 100vw, 66vw" badge={badge} />
      {autres.length > 0 && (
        <div className={`grid gap-2 sm:gap-3 ${autres.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
          {autres.map((p, i) => (
            <CadrePhoto
              key={p.url + i}
              photo={p}
              ratio={autres.length === 3 ? "aspect-square sm:aspect-[4/3]" : "aspect-[4/3]"}
              sizes={autres.length === 3 ? "(max-width: 1023px) 33vw, 22vw" : "(max-width: 1023px) 50vw, 33vw"}
              badge={badge}
            />
          ))}
        </div>
      )}
    </div>
  );
}
