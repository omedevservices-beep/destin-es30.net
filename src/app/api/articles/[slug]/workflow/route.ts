// =====================================================================
// /api/articles/[slug]/workflow — POST : transitions du workflow
// éditorial (RPC en base — la matrice des droits du cahier §3.3 est
// appliquée par la RLS + les fonctions, jamais recopiée ici).
//   soumettre · renvoyer · programmer · publier · retirer · rectifier ·
//   supprimer
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaWorkflow } from "@/lib/server/zod";
import { invaliderContenuPublic } from "@/lib/server/cache-public";

export const runtime = "nodejs";

export async function POST(requete: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { slug } = await params;

    const parsed = schemaWorkflow.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const resultat = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const trouve = await c.query<{ id: string; statut: string }>(
        `SELECT id, statut FROM articles WHERE slug = $1`,
        [slug],
      );
      if (!trouve.rows.length) {
        throw Object.assign(new Error("Article introuvable"), { status: 404 });
      }
      const id = trouve.rows[0].id;

      switch (d.action) {
        case "soumettre":
          await c.query(`SELECT soumettre_en_relecture($1)`, [id]);
          break;
        case "renvoyer":
          await c.query(`SELECT renvoyer_en_brouillon($1, $2)`, [id, d.motif ?? null]);
          break;
        case "programmer":
          await c.query(`SELECT programmer_article($1, $2::timestamptz)`, [id, d.date]);
          break;
        case "publier":
          await c.query(`SELECT publier_article($1)`, [id]);
          break;
        case "retirer":
          await c.query(`SELECT retirer_article($1, $2)`, [id, d.motif]);
          break;
        case "rectifier":
          await c.query(`SELECT rectifier_article($1, $2, $3, $4, $5)`, [
            id,
            d.motif,
            d.titre ?? null,
            d.chapo ?? null,
            d.contenu !== undefined ? JSON.stringify(d.contenu) : null,
          ]);
          break;
        case "supprimer":
          await c.query(`SELECT supprimer_article($1)`, [id]);
          break;
      }

      const apres = await c.query<{ slug: string; statut: string; publie_le: Date | null }>(
        `SELECT slug, statut, publie_le FROM articles WHERE id = $1`,
        [id],
      );
      return apres.rows[0] ?? { slug, statut: "supprime", publie_le: null };
    });

    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ article: resultat });
  } catch (e) {
    return versHttp(e);
  }
}
