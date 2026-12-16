// =====================================================================
// /api/rubriques/[slug] — PATCH (direction) · DELETE (directeur
// général) : la suppression est refusée si la rubrique porte des
// articles (préférer actif=false).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaRubriqueMaj } from "@/lib/server/zod";
import { invaliderContenuPublic } from "@/lib/server/cache-public";

export const runtime = "nodejs";

type Params = { params: Promise<{ slug: string }> };

export async function PATCH(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { slug } = await params;
    const parsed = schemaRubriqueMaj.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: gestion des rubriques réservée à la direction"), {
          code: "42501",
        });
      }
      const actuel = await c.query<{
        nom: string;
        description: string | null;
        couleur: string | null;
        ordre: number;
        actif: boolean;
        pre_moderation: boolean;
      }>(
        `SELECT nom, description, couleur, ordre, actif, pre_moderation
           FROM rubriques WHERE slug = $1`,
        [slug],
      );
      if (actuel.rows.length === 0) throw Object.assign(new Error("Rubrique introuvable"), { status: 404 });
      const a = actuel.rows[0];

      return c.query<{ slug: string }>(
        `UPDATE rubriques
            SET nom = $2, description = $3, couleur = $4, ordre = $5, actif = $6, pre_moderation = $7
          WHERE slug = $1
          RETURNING slug`,
        [
          slug,
          d.nom ?? a.nom,
          d.description !== undefined ? d.description : a.description,
          d.couleur !== undefined ? d.couleur : a.couleur,
          d.ordre ?? a.ordre,
          d.actif ?? a.actif,
          d.pre_moderation ?? a.pre_moderation,
        ],
      );
    });

    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ rubrique: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}

export async function DELETE(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { slug } = await params;

    await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_directeur: boolean }>(`SELECT est_directeur() AS est_directeur`);
      if (!droit.rows[0].est_directeur) {
        throw Object.assign(new Error("DROIT: suppression réservée au directeur général"), {
          code: "42501",
        });
      }
      const liees = await c.query<{ n: string }>(
        `SELECT count(*)::text AS n FROM articles a JOIN rubriques r ON r.id = a.rubrique_id WHERE r.slug = $1`,
        [slug],
      );
      if (Number(liees.rows[0].n) > 0) {
        throw Object.assign(
          new Error("CONFLIT: des articles sont rattachés — désactivez la rubrique (actif=false)"),
          { code: "55000" },
        );
      }
      const r = await c.query(`DELETE FROM rubriques WHERE slug = $1`, [slug]);
      if (r.rowCount !== 1) throw Object.assign(new Error("Rubrique introuvable"), { status: 404 });
    });

    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ supprime: true });
  } catch (e) {
    return versHttp(e);
  }
}
