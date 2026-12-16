// =====================================================================
// /api/droit-de-reponse/[id] — PATCH (DG+REC) : traitement des demandes
// (en_cours → traitee / publiee / rejettee) — transitions par UPDATE
// RLS (policies est_direction) + traite_par/traite_le.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { schemaDroitReponseMaj } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function PATCH(
  requete: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaDroitReponseMaj.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: réservée à la direction"), { code: "42501" });
      }
      return c.query(
        `UPDATE demandes_droit_reponse
            SET statut = $2,
                reponse_publiee = CASE WHEN $2 = 'publiee' THEN $3
                                       WHEN $2 = 'traitee' THEN coalesce($3, reponse_publiee)
                                       ELSE reponse_publiee END,
                motif_rejet = CASE WHEN $2 = 'rejettee' THEN $4 ELSE motif_rejet END,
                traite_par = $5,
                traite_le = now()
          WHERE id = $1
          RETURNING id, statut, reponse_publiee, motif_rejet, traite_le`,
        [
          id,
          d.statut,
          "reponse_publiee" in d ? d.reponse_publiee ?? null : null,
          "motif_rejet" in d ? d.motif_rejet ?? null : null,
          session.sub,
        ],
      );
    });

    if (lignes.rows.length === 0) return erreur("Demande introuvable", 404);
    return json({ demande: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}
