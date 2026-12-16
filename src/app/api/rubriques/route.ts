// =====================================================================
// /api/rubriques — GET : taxonomie active (source de vérité = base).
//                 POST : création (direction — RLS est_direction).
// =====================================================================
import { anon, avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaRubriqueCreer } from "@/lib/server/zod";
import { invaliderContenuPublic } from "@/lib/server/cache-public";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const lignes = await anon((c) =>
      c.query(
        `SELECT slug, nom, description, couleur, ordre, pre_moderation
           FROM rubriques
          WHERE actif
          ORDER BY ordre, nom`,
      ),
    );
    return json({ rubriques: lignes.rows });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaRubriqueCreer.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: gestion des rubriques réservée à la direction"), {
          code: "42501",
        });
      }
      return c.query<{ slug: string }>(
        `INSERT INTO rubriques (slug, nom, description, couleur, ordre, pre_moderation)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING slug`,
        [d.slug, d.nom, d.description ?? null, d.couleur ?? null, d.ordre, d.pre_moderation],
      );
    });

    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ rubrique: lignes.rows[0] }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
