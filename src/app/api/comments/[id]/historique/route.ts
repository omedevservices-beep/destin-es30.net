// =====================================================================
// GET /api/comments/[id]/historique — traçabilité d'un commentaire.
//
// Relit le journal d'audit (immuable) pour un commentaire : approbation,
// rejet, masquage, modification (texte avant/après), bannissement de son
// auteur, suppression. Pour chaque action : qui, avec quel rôle, quand.
// Réservé à la direction (mêmes droits que la page « Journal d'audit »).
// Fonctionne aussi pour un commentaire déjà supprimé définitivement :
// sa trace reste au journal.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

const RE_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(requete: Request, { params }: Params): Promise<Response> {
  try {
    const { id } = await params;
    if (!RE_UUID.test(id)) return erreur("Identifiant invalide", 400);
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);
    const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ d: boolean }>(`SELECT est_direction() AS d`),
    );
    if (!droit.rows[0].d) return erreur("Historique réservé à la direction", 403);

    const lignes = await avecRole({ role: "service_role" }, (c) =>
      c.query(
        `SELECT j.id, j.action, j.cree_le, j.acteur_role, j.details,
                coalesce(p.nom_complet, 'Compte supprimé') AS acteur
           FROM audit_logs j
           LEFT JOIN profiles p ON p.id = j.acteur_id
          WHERE (j.cible_type = 'commentaire' AND j.cible_id = $1)
             OR (j.action = 'bannissement' AND j.details->>'commentaire' = $1)
          ORDER BY j.cree_le ASC
          LIMIT 200`,
        [id],
      ),
    );
    return json({ historique: lignes.rows }, 200, { "cache-control": "no-store, private" });
  } catch (e) {
    return versHttp(e);
  }
}
