// =====================================================================
// GET /api/comments/notifications — notifications de l'administration.
//
// Interrogée régulièrement par la cloche de l'espace d'administration :
// renvoie le nombre de commentaires à traiter (en attente, signalés) et
// les derniers commentaires en attente (auteur, extrait, article, date).
// Réservée à la rédaction (modérateur et au-delà). Jamais mise en cache :
// la réponse dépend de la personne connectée et change à chaque dépôt.
// Aucune donnée sensible : ni empreinte, ni adresse, ni courriel.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";

export const runtime = "nodejs";

/** Nombre maximal de commentaires listés dans le panneau de la cloche. */
const NB_DERNIERS = 8;
/** Longueur de l'extrait affiché (le texte complet reste dans la gestion). */
const LONGUEUR_EXTRAIT = 140;

const SANS_CACHE = { "cache-control": "no-store, private" };

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);
    // Contrôle du rôle par la base elle-même (fonction est_moderateur)
    const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ m: boolean }>(`SELECT est_moderateur() AS m`),
    );
    if (!droit.rows[0].m) return erreur("Réservé à la rédaction", 403);

    // Lecture en service_role : la rédaction voit tout ce qui attend
    const resultat = await avecRole({ role: "service_role" }, async (c) => {
      const compteurs = await c.query<{ en_attente: number; signales: number; dernier: Date | null }>(
        `SELECT count(*) FILTER (WHERE statut = 'en_attente')::int AS en_attente,
                count(*) FILTER (WHERE statut = 'signale')::int    AS signales,
                max(cree_le) FILTER (WHERE statut = 'en_attente')   AS dernier
           FROM commentaires`,
      );
      const derniers = await c.query(
        `SELECT cm.id, left(cm.contenu, $2) AS extrait, length(cm.contenu) > $2 AS tronque,
                cm.cree_le, (cm.auteur_id IS NULL) AS visiteur,
                coalesce(p.nom_complet, cm.auteur_nom, 'Auteur inconnu') AS auteur,
                a.slug AS article_slug, a.titre AS article_titre
           FROM commentaires cm
           JOIN articles a ON a.id = cm.article_id
           LEFT JOIN profiles p ON p.id = cm.auteur_id
          WHERE cm.statut = 'en_attente'
          ORDER BY cm.cree_le DESC
          LIMIT $1`,
        [NB_DERNIERS, LONGUEUR_EXTRAIT],
      );
      const l = compteurs.rows[0];
      return {
        en_attente: l.en_attente,
        signales: l.signales,
        dernier_le: l.dernier ? l.dernier.toISOString() : null,
        derniers: derniers.rows,
      };
    });
    return json({ ...resultat, serveur_le: new Date().toISOString() }, 200, SANS_CACHE);
  } catch (e) {
    return versHttp(e);
  }
}
