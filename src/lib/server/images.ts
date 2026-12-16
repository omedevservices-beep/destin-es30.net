// =====================================================================
// Traitement des images (F-27 : compression + miniatures).
// Tout est ré-encodé en WebP : format moderne, léger, universel.
// =====================================================================
import sharp from "sharp";

export type ImageTraitee = {
  principale: Buffer;
  miniature: Buffer;
  largeur: number | null;
  hauteur: number | null;
  mime: "image/webp";
};

const LARGEUR_MAX = 1600;
const LARGEUR_MINIATURE = 400;

/**
 * Compresse l'image (largeur max1600 px) et génère la miniature
 * (400 px). Lève une erreur VALIDATION si le fichier n'est pas une
 * image exploitable.
 */
export async function traiterImage(tampon: Buffer): Promise<ImageTraitee> {
  try {
    const principale = await sharp(tampon)
      .rotate()
      .resize({ width: LARGEUR_MAX, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();

    const miniature = await sharp(tampon)
      .rotate()
      .resize({ width: LARGEUR_MINIATURE, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 75, effort: 4 })
      .toBuffer();

    const meta = await sharp(principale).metadata();
    return {
      principale,
      miniature,
      largeur: meta.width ?? null,
      hauteur: meta.height ?? null,
      mime: "image/webp",
    };
  } catch {
    throw Object.assign(new Error("VALIDATION: fichier image illisible ou corrompu"), {
      code: "22023",
    });
  }
}
