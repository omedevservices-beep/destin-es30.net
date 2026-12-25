// =====================================================================
// Stockage des médias : Supabase Storage en production, disque local
// en développement (aucun secret côté client ; le service role ne
// sert que d'ici).
// =====================================================================
import fs from "node:fs/promises";
import path from "node:path";

const BUCKET = "medias";

function modeLocal(): boolean {
  return !process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY;
}

function dossierLocal(): string {
  // Le dossier par défaut est écrit en toutes lettres (public/uploads/medias) pour que
  // Turbopack ne suive que lui ; le dossier configurable est marqué turbopackIgnore,
  // sinon le traçage embarquerait TOUT le projet dans le paquet serveur.
  return process.env.MEDIA_LOCAL_DIR
    ? path.resolve(/* turbopackIgnore: true */ process.env.MEDIA_LOCAL_DIR)
    : path.join(process.cwd(), "public", "uploads", "medias");
}

/** URL publique d'un média à partir de son chemin dans le bucket. */
export function urlMedia(chemin: string): string {
  if (modeLocal()) {
    return `/uploads/medias/${chemin}`;
  }
  return `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}/${chemin}`;
}

/** URL de la miniature (convention : sous-dossier thumbs/). */
export function urlMiniature(chemin: string): string {
  const base = path.posix.basename(chemin);
  return urlMedia(path.posix.join("thumbs", base));
}

/**
 * Écrit le fichier et renvoie son URL publique.
 * Local : public/uploads/medias/<chemin> · Prod : bucket Supabase.
 */
export async function stoquerFichier(chemin: string, tampon: Buffer, mime: string): Promise<string> {
  if (modeLocal()) {
    const racine = dossierLocal();
    const cible = path.join(/* turbopackIgnore: true */ racine, chemin);
    // Défense en profondeur : le chemin (généré côté serveur) ne doit jamais sortir du dossier médias
    if (!path.resolve(cible).startsWith(path.resolve(racine) + path.sep)) {
      throw Object.assign(new Error("Chemin de média invalide"), { status: 400 });
    }
    await fs.mkdir(path.dirname(cible), { recursive: true });
    await fs.writeFile(cible, tampon);
    return urlMedia(chemin);
  }

  const { createClient } = await import("@supabase/supabase-js");
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });
  const { error } = await client.storage.from(BUCKET).upload(chemin, tampon, {
    contentType: mime,
    upsert: false,
  });
  if (error) {
    throw Object.assign(new Error(`Échec du stockage : ${error.message}`), { status: 500 });
  }
  return urlMedia(chemin);
}

/**
 * Fichier disque d'un média local (« /uploads/medias/… »), ou null si l'adresse
 * n'en est pas un ou sort du dossier médias. Sert à lire la photo d'un article
 * sans repasser par le réseau (aperçu de partage en développement/préproduction).
 */
export function fichierMediaLocal(url: string): string | null {
  const prefixe = "/uploads/medias/";
  if (!url.startsWith(prefixe)) return null;
  const racine = dossierLocal();
  let relatif: string;
  try {
    relatif = decodeURIComponent(url.slice(prefixe.length).split(/[?#]/)[0]);
  } catch {
    return null;
  }
  const cible = path.resolve(/* turbopackIgnore: true */ racine, relatif);
  return cible.startsWith(path.resolve(racine) + path.sep) ? cible : null;
}
