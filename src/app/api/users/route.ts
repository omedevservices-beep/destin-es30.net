// =====================================================================
// GET /api/users — liste des comptes (direction uniquement) pour le
// back-office « Utilisateurs ».
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);

    // Droit vérifié en RLS (authenticated)…
    const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`),
    );
    if (!droit.rows[0].est_direction) {
      throw Object.assign(new Error("DROIT: liste des comptes réservée à la direction"), {
        code: "42501",
      });
    }

    // …puis lecture complète (e-mail/téléphone) en service_role :
    // les colonnes privées de profiles ne sont pas accordées en clair.
    const lignes = await avecRole({ role: "service_role" }, (c) =>
      c.query(
        `SELECT p.id, p.nom_complet, p.email, p.role, p.actif, p.banni, p.telephone, p.cree_le,
                (SELECT count(*) FROM articles a WHERE a.auteur_id = p.id) AS articles
           FROM profiles p
          ORDER BY p.cree_le DESC`,
      ),
    );
    return json({ users: lignes.rows });
  } catch (e) {
    return versHttp(e);
  }
}
