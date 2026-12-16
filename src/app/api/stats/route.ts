// =====================================================================
// /api/stats — GET (DG+REC) : RPC stats_tableau_bord() (vues, top
// rubriques, abonnés push, commentaires en attente, envois/clics…).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ stats: unknown }>(`SELECT stats_tableau_bord() AS stats`),
    );

    return json({ stats: lignes.rows[0].stats });
  } catch (e) {
    return versHttp(e);
  }
}
