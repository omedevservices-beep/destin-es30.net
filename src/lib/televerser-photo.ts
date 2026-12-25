// =====================================================================
// Téléversement d'une photo d'article vers /api/media (navigateur).
// Même circuit pour la photo à la une et pour les photos 2 à 4 : mêmes
// formats (JPEG, PNG, WebP, AVIF), même limite de taille, même traitement
// serveur (conversion WebP + miniature), même stockage.
// =====================================================================
import { getToken } from "./client-api";

export interface PhotoTeleversee {
  url: string;
  alt: string;
  legende: string;
  credit: string;
}

/**
 * Envoie le fichier et renvoie la photo enregistrée, ou un message d'erreur
 * lisible (jamais d'exception : l'éditeur affiche le message tel quel).
 */
export async function televerserPhoto(
  fichier: File,
  champs: { alt: string; legende?: string; credit?: string },
): Promise<{ ok: true; photo: PhotoTeleversee } | { ok: false; message: string }> {
  const alt = champs.alt.trim();
  if (alt.length < 3) return { ok: false, message: "Le texte alternatif de l’image est obligatoire (3 caractères minimum)" };
  try {
    const form = new FormData();
    form.append("fichier", fichier);
    form.append("alt", alt);
    if (champs.legende?.trim()) form.append("legende", champs.legende.trim());
    if (champs.credit?.trim()) form.append("credit", champs.credit.trim());
    const token = getToken();
    const reponse = await fetch("/api/media", {
      method: "POST",
      headers: token ? { authorization: `Bearer ${token}` } : {},
      body: form,
    });
    const corps = await reponse.json().catch(() => ({}));
    if (!reponse.ok) {
      return { ok: false, message: typeof corps.erreur === "string" ? corps.erreur : `Échec du téléversement (${reponse.status})` };
    }
    return {
      ok: true,
      photo: {
        url: corps.media.url as string,
        alt: corps.media.alt as string,
        legende: (corps.media.legende ?? champs.legende ?? "") as string,
        credit: (corps.media.credit ?? champs.credit ?? "") as string,
      },
    };
  } catch {
    return { ok: false, message: "Réseau indisponible pendant le téléversement" };
  }
}
