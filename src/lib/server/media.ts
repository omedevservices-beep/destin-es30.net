// =====================================================================
// Validation des métadonnées médias (F-24 / F-27 du cahier).
// Unit-testable sans base ni stockage.
// =====================================================================
import { z } from "zod";

export const MIME_AUTORISES = ["image/jpeg", "image/png", "image/webp", "image/avif"] as const;
export const TAILLE_MAX_OCTETS = 10 * 1024 * 1024; //10 Mo (contrainte table medias)

/** Métadonnées obligatoires : alt OBLIGATOIRE (cahier F-24, accessibilité). */
export const schemaMetaMedia = z.object({
  alt: z
    .string()
    .trim()
    .min(3, "le texte alternatif est obligatoire (3 caractères minimum)")
    .max(300),
  legende: z.string().trim().max(500).optional(),
  credit: z.string().trim().max(200).optional(),
});

export type MetaMedia = z.infer<typeof schemaMetaMedia>;

/**
 * Contrôle du fichier brut (avant traitement) :
 * renvoie un message d'erreur ou null si le fichier est acceptable.
 */
export function verifierFichier(f: { type: string; taille: number }): string | null {
  if (!(MIME_AUTORISES as readonly string[]).includes(f.type)) {
    return `format non autorisé : ${f.type || "inconnu"} — autorisés : ${MIME_AUTORISES.join(", ")}`;
  }
  if (f.taille < 1) return "fichier vide";
  if (f.taille > TAILLE_MAX_OCTETS) {
    return `taille maximale : ${TAILLE_MAX_OCTETS / (1024 * 1024)} Mo`;
  }
  return null;
}
