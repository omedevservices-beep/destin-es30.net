// =====================================================================
// /api/audit — GET (DG + rédacteur en chef) : consultation du journal
// immuable, filtres + pagination par id décroissant (clé « avant »).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { schemaAuditRecherche } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const url = new URL(requete.url);
    const parsed = schemaAuditRecherche.safeParse({
      action: url.searchParams.get("action") ?? undefined,
      cible_type: url.searchParams.get("cible_type") ?? undefined,
      avant: url.searchParams.get("avant") ?? undefined,
      limite: url.searchParams.get("limite") ?? undefined,
    });
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: consultation réservée à la direction"), {
          code: "42501",
        });
      }
      return c.query(
        `SELECT id, acteur_id, acteur_role, action, cible_type, cible_id, details, cree_le
           FROM audit_logs
          WHERE ($1::text IS NULL OR action = $1)
            AND ($2::text IS NULL OR cible_type = $2)
            AND ($3::bigint IS NULL OR id < $3)
          ORDER BY id DESC
          LIMIT $4`,
        [d.action ?? null, d.cible_type ?? null, d.avant ?? null, d.limite],
      );
    });

    const dernier = lignes.rows.at(-1);
    return json({
      journaux: lignes.rows,
      suivant: lignes.rows.length === d.limite && dernier ? String(dernier.id) : null,
    });
  } catch (e) {
    return versHttp(e);
  }
}
