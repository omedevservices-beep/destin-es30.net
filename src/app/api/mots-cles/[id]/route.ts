// =====================================================================
// /api/mots-cles/[id] — PATCH (direction : DG+REC) · DELETE (DG).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaMotCle } from "@/lib/server/zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function PATCH(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaMotCle.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: modification réservée à la direction"), { code: "42501" });
      }
      return c.query<{ id: string; libelle: string }>(
        `UPDATE mots_cles SET libelle = $2 WHERE id = $1 RETURNING id, libelle`,
        [id, parsed.data.libelle.toLowerCase()],
      );
    });

    if (lignes.rows.length === 0) return erreur("Mot-clé introuvable", 404);
    return json({ motCle: lignes.rows[0] });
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
      const liees = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM articles_mots_cles WHERE mot_cle_id = $1`,
        [id],
      );
      if (Number(liees.rows[0].n) > 0) {
        throw Object.assign(
          new Error("CONFLIT: mot-clé utilisé par des articles — détachez-le d'abord"),
          { code: "55000" },
        );
      }
      const r = await c.query(`DELETE FROM mots_cles WHERE id = $1`, [id]);
      if (r.rowCount !== 1) throw Object.assign(new Error("Mot-clé introuvable"), { status: 404 });
    });

    return json({ supprime: true });
  } catch (e) {
    return versHttp(e);
  }
}
