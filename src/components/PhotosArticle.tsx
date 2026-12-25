import SafeImage from "./SafeImage";
import type { PhotoArticle } from "@/lib/corps-article";

// =====================================================================
// Photos d'un article — règle de cadrage (révisée le 2026-12-25, demande du
// fondateur) : LE CADRE S'ADAPTE À LA PHOTO, jamais l'inverse.
//  - une photo seule (à la une, ou placée dans le texte) garde ses proportions
//    réelles : horizontale en pleine largeur, verticale en affichage vertical
//    (hauteur limitée à l'écran pour laisser lire). Aucune bande floue, aucune
//    déformation, aucun recadrage ;
//  - plusieurs photos côte à côte forment une rangée « justifiée » : même
//    hauteur pour toutes, chaque largeur proportionnelle au format de la photo,
//    donc chaque photo est montrée entière (seuls les formats extrêmes, plus
//    étroits que 3:5 ou plus larges que 2:1, sont très légèrement recadrés pour
//    que la rangée reste lisible sur téléphone).
// Les dimensions réelles viennent de la table medias (lecture de l'article).
// Sans dimensions connues (ancienne photo extérieure), le cadre par défaut
// 3:2 (ou 4:3 dans une rangée) est utilisé, rempli sans bande floue.
// =====================================================================

/** Proportions réelles (largeur / hauteur) d'une photo, si elles sont connues. */
export function ratioPhoto(photo: { largeur?: number; hauteur?: number }): number | null {
  return photo.largeur && photo.hauteur && photo.largeur > 0 && photo.hauteur > 0 ? photo.largeur / photo.hauteur : null;
}

/** Bornes des proportions dans une rangée de photos (formats extrêmes). */
const RATIO_RANGEE_MIN = 0.6;
const RATIO_RANGEE_MAX = 2;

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
 * Une photo seule, aux proportions de la photo.
 *  - horizontale : pleine largeur de la colonne ;
 *  - verticale : affichage vertical, hauteur limitée à l'écran (hauteurMaxVh),
 *    le cadre et la légende prennent exactement la largeur de la photo ;
 *  - proportions inconnues : cadre 3:2 rempli (cover), comme auparavant mais
 *    sans bande floue.
 */
export function CadrePhoto({
  photo,
  prioritaire = false,
  sizes,
  badge,
  hauteurMaxVh = 85,
}: {
  photo: PhotoArticle;
  prioritaire?: boolean;
  sizes: string;
  badge: string;
  /** Hauteur maximale d'une photo verticale, en pourcentage de la hauteur d'écran */
  hauteurMaxVh?: number;
}) {
  const ratio = ratioPhoto(photo);
  const commun = { src: photo.url, alt: photo.alt, fallbackLabel: badge, prioritaire, sizes, largeur: photo.largeur, hauteur: photo.hauteur };

  // Proportions inconnues : cadre 3:2 rempli
  if (ratio === null) {
    return (
      <figure className="min-w-0">
        <div className="overflow-hidden rounded-md bg-soft aspect-[3/2]">
          <SafeImage {...commun} className="photo-article block w-full h-full object-cover" />
        </div>
        <Legende legende={photo.legende} credit={photo.credit} />
      </figure>
    );
  }

  // Horizontale : pleine largeur, hauteur déduite de ses proportions
  if (ratio >= 1) {
    return (
      <figure className="min-w-0">
        <div className="overflow-hidden rounded-md bg-soft">
          <SafeImage {...commun} className="photo-article photo-naturelle block w-full h-auto object-contain" />
        </div>
        <Legende legende={photo.legende} credit={photo.credit} />
      </figure>
    );
  }

  // Verticale : largeur CALCULÉE d'après les proportions réelles — toute la
  // largeur disponible, ou celle qui donne une hauteur de hauteurMaxVh % de
  // l'écran si elle est plus petite. (La taille « automatique » du navigateur
  // n'est pas fiable : elle dépend des variantes annoncées.) La figure, donc la
  // légende, a exactement la largeur de la photo : aucune bande sur les côtés.
  return (
    <figure className="mx-auto max-w-full" style={{ width: `min(100%, calc(${hauteurMaxVh}vh * ${ratio.toFixed(4)}))` }}>
      <div className="overflow-hidden rounded-md" style={{ aspectRatio: String(ratio) }}>
        <SafeImage {...commun} className="photo-article photo-naturelle block w-full h-full object-contain" />
      </div>
      <Legende legende={photo.legende} credit={photo.credit} />
    </figure>
  );
}

/**
 * Rangée de photos « justifiée » : même hauteur, largeurs proportionnelles aux
 * formats (flex-grow = proportions), donc aucune photo n'est réduite au centre
 * d'un cadre ni coupée (hors formats extrêmes bornés).
 */
function RangeePhotos({ photos, sizes, badge, prioritaire = false }: { photos: PhotoArticle[]; sizes: string; badge: string; prioritaire?: boolean }) {
  return (
    <div className="flex gap-2 sm:gap-3 items-start">
      {photos.map((p, i) => {
        const brut = ratioPhoto(p) ?? 4 / 3;
        const ratio = Math.min(RATIO_RANGEE_MAX, Math.max(RATIO_RANGEE_MIN, brut));
        return (
          <figure key={p.url + i} className="min-w-0" style={{ flex: `${ratio} 1 0%` }}>
            <div className="overflow-hidden rounded-md bg-soft" style={{ aspectRatio: String(ratio) }}>
              <SafeImage
                src={p.url}
                alt={p.alt}
                fallbackLabel={badge}
                prioritaire={prioritaire && i === 0}
                sizes={sizes}
                largeur={p.largeur}
                hauteur={p.hauteur}
                className="photo-article photo-rangee block w-full h-full object-cover"
              />
            </div>
            <Legende legende={p.legende} credit={p.credit} />
          </figure>
        );
      })}
    </div>
  );
}

/**
 * Composition photographique en tête d'article : la photo à la une et les
 * photos supplémentaires qui ne sont pas placées dans le texte.
 *  - 1 photo  : photo principale seule, à ses proportions ;
 *  - 2 photos : rangée justifiée des deux photos ;
 *  - 3 photos : principale à ses proportions, rangée de deux photos dessous ;
 *  - 4 photos : principale à ses proportions, rangée de trois photos dessous.
 */
export default function PhotosArticle({ photos, badge }: { photos: PhotoArticle[]; badge: string }) {
  if (!photos.length) return null;
  const [principale, ...autres] = photos;

  if (photos.length === 2) {
    return (
      <div className="mb-6">
        <RangeePhotos photos={photos} sizes="(max-width: 1023px) 50vw, 33vw" badge={badge} prioritaire />
      </div>
    );
  }

  return (
    <div className="mb-6 space-y-2 sm:space-y-3">
      <CadrePhoto photo={principale} prioritaire sizes="(max-width: 1023px) 100vw, 66vw" badge={badge} />
      {autres.length > 0 && (
        <RangeePhotos
          photos={autres}
          sizes={autres.length === 3 ? "(max-width: 1023px) 33vw, 22vw" : "(max-width: 1023px) 50vw, 33vw"}
          badge={badge}
        />
      )}
    </div>
  );
}
