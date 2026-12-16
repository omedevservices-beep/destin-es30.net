// =====================================================================
// /api/settings — :
//   · GET  (public) : clés/valeurs non secrètes (cache5 min)
//   · PUT  (DG)     : écriture d'une clé (RLS est_directeur)
// Les secrets vivent en variables d'environnement (annexe2 du cahier),
// jamais dans cette table.
// =====================================================================
import { avecRole, anon } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { schemaSettingsMaj } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const lignes = await anon((c) =>
      c.query<{ cle: string; valeur: unknown; modifie_le: Date }>(
        `SELECT cle, valeur, modifie_le FROM settings ORDER BY cle`,
      ),
    );
    return json(
      { reglages: lignes.rows },
      200,
      { "cache-control": "public, max-age=300" },
    );
  } catch (e) {
    return versHttp(e);
  }
}

export async function PUT(requete: Request): Promise<Response> {
  try {
    const corps = await requete.json().catch(() => null);
    const parsed = schemaSettingsMaj.safeParse(corps);
    if (!parsed.success) return erreurZod(parsed.error.issues);
    if (!corps || typeof corps !== "object" || !("valeur" in corps)) {
      return erreur("Champ « valeur » requis", 400);
    }

    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_directeur: boolean }>(`SELECT est_directeur() AS est_directeur`);
      if (!droit.rows[0].est_directeur) {
        throw Object.assign(new Error("DROIT: écriture réservée à la direction"), { code: "42501" });
      }
      return c.query<{ cle: string; modifie_le: Date }>(
        `INSERT INTO settings (cle, valeur, modifie_par)
         VALUES ($1, $2::jsonb, $3)
         ON CONFLICT (cle) DO UPDATE SET valeur = EXCLUDED.valeur, modifie_par = EXCLUDED.modifie_par
         RETURNING cle, modifie_le`,
        [parsed.data.cle, JSON.stringify(parsed.data.valeur ?? null), session.sub],
      );
    });

    return json({ reglage: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}
