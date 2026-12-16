// =====================================================================
// /api/sous-rubriques/[id] — PATCH (direction) · DELETE (DG).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaSousRubriqueMaj } from "@/lib/server/zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaSousRubriqueMaj.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: gestion des sous-rubriques réservée à la direction"), {
          code: "42501",
        });
      }
      const actuel = await c.query<{ slug: string; nom: string; ordre: number }>(
        `SELECT slug, nom, ordre FROM sous_rubriques WHERE id = $1`,
        [id],
      );
      if (actuel.rows.length === 0) throw Object.assign(new Error("Sous-rubrique introuvable"), { status: 404 });
      const a = actuel.rows[0];

      return c.query<{ slug: string }>(
        `UPDATE sous_rubriques SET slug = $2, nom = $3, ordre = $4 WHERE id = $1 RETURNING slug`,
        [id, d.slug ?? a.slug, d.nom ?? a.nom, d.ordre ?? a.ordre],
      );
    });

    return json({ sousRubrique: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}

export async function DELETE(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_directeur: boolean }>(`SELECT est_directeur() AS est_directeur`);
      if (!droit.rows[0].est_directeur) {
        throw Object.assign(new Error("DROIT: suppression réservée au directeur général"), {
          code: "42501",
        });
      }
      const r = await c.query(`DELETE FROM sous_rubriques WHERE id = $1`, [id]);
      if (r.rowCount !== 1) throw Object.assign(new Error("Sous-rubrique introuvable"), { status: 404 });
    });

    return json({ supprime: true });
  } catch (e) {
    return versHttp(e);
  }
}
