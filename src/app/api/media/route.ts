// =====================================================================
// /api/media — POST (upload, rédaction) · GET (bibliothèque).
// F-27 : validation type/taille (Zod), compression + miniature (sharp),
// alt OBLIGATOIRE (F-24), légende, crédit photo.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT, sessionExigee } from "@/lib/server/jwt";
import { traiterImage } from "@/lib/server/images";
import { schemaMetaMedia, verifierFichier } from "@/lib/server/media";
import { stoquerFichier, urlMedia, urlMiniature } from "@/lib/server/storage";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);

    const form = await requete.formData().catch(() => null);
    if (!form) return erreur("Corps multipart attendu (champ « fichier »)", 400);

    const brut = form.get("fichier");
    if (!(brut instanceof File)) return erreur("Champ « fichier » absent", 400);

    //1. Métadonnées (alt obligatoire)
    const meta = schemaMetaMedia.safeParse({
      alt: form.get("alt") ?? undefined,
      legende: form.get("legende") ?? undefined,
      credit: form.get("credit") ?? undefined,
    });
    if (!meta.success) return erreurZod(meta.error.issues);

    //2. Type + taille (10 Mo max, formats image)
    const refus = verifierFichier({ type: brut.type, taille: brut.size });
    if (refus) return erreur(refus, 400);

    //3. Compression + miniature (rejette aussi les fichiers non image)
    const tampon = Buffer.from(await brut.arrayBuffer());
    const traitee = await traiterImage(tampon);

    //4. Stockage (chemin horodaté unique)
    const racine = `${Date.now()}-${Math.random().toString(36).slice(2, 10)}.webp`;
    const chemin = racine;
    const [urlPrincipale, urlMiniatureUrl] = await Promise.all([
      stoquerFichier(chemin, traitee.principale, traitee.mime),
      stoquerFichier(`thumbs/${racine}`, traitee.miniature, traitee.mime),
    ]);

    //5. Enregistrement en base (RLS : rédaction uniquement)
    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ id: string; chemin: string }>(
        `INSERT INTO medias (chemin, alt, legende, credit, mime_type, taille_octets, largeur, hauteur, auteur_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING id, chemin`,
        [
          chemin,
          meta.data.alt,
          meta.data.legende ?? null,
          meta.data.credit ?? null,
          traitee.mime,
          traitee.principale.length,
          traitee.largeur,
          traitee.hauteur,
          session.sub,
        ],
      ),
    );

    return json(
      {
        media: {
          id: lignes.rows[0].id,
          chemin,
          url: urlPrincipale,
          miniature: urlMiniatureUrl,
          alt: meta.data.alt,
          legende: meta.data.legende ?? null,
          credit: meta.data.credit ?? null,
          largeur: traitee.largeur,
          hauteur: traitee.hauteur,
          taille_octets: traitee.principale.length,
        },
      },
      201,
    );
  } catch (e) {
    return versHttp(e);
  }
}

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const url = new URL(requete.url);
    const limite = Math.min(Math.max(Number(url.searchParams.get("limite") ?? 30) || 30, 1), 100);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query(
        `SELECT m.id, m.chemin, m.alt, m.legende, m.credit, m.mime_type,
                m.taille_octets, m.largeur, m.hauteur, m.cree_le,
                p.nom_complet AS auteur_nom
           FROM medias m
           LEFT JOIN profiles p ON p.id = m.auteur_id
          ORDER BY m.cree_le DESC
          LIMIT $1`,
        [limite],
      ),
    );

    return json({
      medias: lignes.rows.map((m) => ({
        ...m,
        url: urlMedia(m.chemin as string),
        miniature: urlMiniature(m.chemin as string),
      })),
    });
  } catch (e) {
    return versHttp(e);
  }
}
