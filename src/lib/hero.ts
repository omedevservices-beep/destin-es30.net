/** Photos locales du slider « bande passante ».
 *
 *  Depuis le 2026-12-25 (consigne du fondateur), le Hero puise UNIQUEMENT dans
 *  public/Assets/hero/nouveau. Les fichiers d'origine y sont conservés ; les
 *  versions servies sont des WebP à leur taille d'origine (jamais agrandies,
 *  1 600 px au plus), avec une copie 400 px pour les téléphones.
 *  Nom des fichiers : « hero-nX-<largeur>.webp » (la largeur sert au srcset).
 *
 *  Cadre panoramique 1080 × 399 (≈ 2,7:1), celui de l'image de référence :
 *   - « couvrir »  : image au même ratio, elle remplit exactement le cadre
 *                    (aucune déformation, aucun recadrage significatif) ;
 *   - « contenir » : image d'un autre format (bannière 16:9 avec du texte
 *                    jusqu'aux bords) affichée entière sur le fond marine,
 *                    sans rien couper ni étirer.
 *  Les anciens visuels (hero2 à hero9) restent dans public/Assets/hero. */
export type AjustementHero = "couvrir" | "contenir";

export const PHOTOS_HERO: { src: string; alt: string; slug: string; ajustement: AjustementHero }[] = [
  { src: "/Assets/hero/nouveau/hero-n1-1080.webp", alt: "Militaires des FARDC devant le drapeau de la RDC", slug: "", ajustement: "couvrir" },
  { src: "/Assets/hero/nouveau/hero-n2-1600.webp", alt: "Campagne « Tolonga na mapinga, Bendele ekweya té ! »", slug: "", ajustement: "couvrir" },
  { src: "/Assets/hero/nouveau/hero-n3-1600.webp", alt: "Campagne « Vyote kwa ajili ya nchi ! » : défendons la patrie", slug: "", ajustement: "couvrir" },
  { src: "/Assets/hero/nouveau/hero-n4-1600.webp", alt: "DESTINÉES30.NET, l'actualité en temps réel", slug: "", ajustement: "contenir" },
];
