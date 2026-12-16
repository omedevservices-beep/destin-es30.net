// =====================================================================
// /api/sous-rubriques — GET (public : sous-catégories des rubriques
// visibles) · POST (direction).
// =====================================================================
import { anon, avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaSousRubriqueCreer } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const lignes = await anon((c) =>
      c.query(
        `SELECT s.id, s.slug, s.nom, s.ordre, r.slug AS rubrique
           FROM sous_rubriques s
           JOIN rubriques r ON r.id = s.rubrique_id
          WHERE r.actif
          ORDER BY r.ordre, s.ordre, s.nom`,
      ),
    );
    return json({ sousRubriques: lignes.rows });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaSousRubriqueCreer.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: gestion des sous-rubriques réservée à la direction"), {
          code: "42501",
        });
      }
      return c.query<{ id: string; slug: string }>(
        `INSERT INTO sous_rubriques (rubrique_id, slug, nom, ordre)
         SELECT r.id, $2, $3, $4 FROM rubriques r WHERE r.slug = $1
         RETURNING id, slug`,
        [d.rubrique, d.slug, d.nom, d.ordre],
      );
    });

    if (lignes.rows.length === 0) {
      return erreur("Rubrique parente introuvable", 404);
    }
    return json({ sousRubrique: lignes.rows[0] }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
