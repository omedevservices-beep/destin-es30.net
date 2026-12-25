// =====================================================================
// /api/articles/[slug] — détail, mise à jour (autosave), suppression.
//   GET    : public = publié ; la RLS laisse le staff lire ses lignes.
//   PATCH  : autosave — la RLS n'autorise que SES brouillons/en_relecture.
//   DELETE : suppression définitive (RPC, DG uniquement).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { masquerCompteAuteur } from "@/lib/signature";
import { schemaArticleMaj } from "@/lib/server/zod";
import { invaliderContenuPublic } from "@/lib/server/cache-public";

export const runtime = "nodejs";

type Params = { params: Promise<{ slug: string }> };

export async function GET(requete: Request, { params }: Params): Promise<Response> {
  try {
    const { slug } = await params;
    const session = await lireJWT(requete);
    const rev = session ? { role: "authenticated" as const, sub: session.sub } : { role: "anon" as const };

    const lignes = await avecRole(rev, (c) =>
      c.query(
        `SELECT a.slug, a.titre, a.chapo, a.contenu, a.type, a.urgent, a.vues, a.statut,
                a.publie_le, a.rectifie_le, a.retire_le, a.motif_retrait, a.cree_le, a.modifie_le,
                a.meta_description, a.image_url, a.image_alt, a.legende, a.credit,
                a.auteur_id, r.slug AS rubrique_slug, r.nom AS rubrique_nom,
                p.nom_complet AS auteur_nom
           FROM articles a
           JOIN rubriques r ON r.id = a.rubrique_id
           LEFT JOIN profiles p ON p.id = a.auteur_id
          WHERE a.slug = $1`,
        [slug],
      ),
    );
    if (!lignes.rows.length) return erreur("Article introuvable", 404);
    // Visiteur non connecté : ni nom ni identifiant du compte auteur (2026-12-25)
    return json({ article: session ? lignes.rows[0] : masquerCompteAuteur(lignes.rows[0]) });
  } catch (e) {
    return versHttp(e);
  }
}

export async function PATCH(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const { slug } = await params;
    const parsed = schemaArticleMaj.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      // L'article est-il visible pour l'appelant ? (publié = visible de
      // tous, brouillon = visible de son auteur / de la direction)
      const visible = await c.query<{ id: string; statut: string }>(
        `SELECT id, statut FROM articles WHERE slug = $1`,
        [slug],
      );
      if (!visible.rows.length) {
        throw Object.assign(new Error("Article introuvable"), { status: 404 });
      }

      let rubriqueId: string | null = null;
      if (d.rubrique) {
        const rub = await c.query<{ id: string }>(`SELECT id FROM rubriques WHERE slug = $1 AND actif`, [
          d.rubrique,
        ]);
        if (!rub.rows.length) {
          throw Object.assign(new Error("VALIDATION: rubrique inconnue"), { code: "22023" });
        }
        rubriqueId = rub.rows[0].id;
      }

      const maj = await c.query(
        `UPDATE articles SET
            titre     = COALESCE($2, titre),
            chapo     = COALESCE($3, chapo),
            contenu   = COALESCE($4::jsonb, contenu),
            rubrique_id = COALESCE($5, rubrique_id),
            type      = COALESCE($6, type),
            urgent    = COALESCE($7, urgent),
            meta_description = COALESCE($8, meta_description),
            image_url = CASE WHEN $9::boolean THEN $10::text ELSE image_url END,
            image_alt = CASE WHEN $11::boolean THEN $12::text ELSE image_alt END,
            legende = CASE WHEN $13::boolean THEN $14::text ELSE legende END,
            credit = CASE WHEN $15::boolean THEN $16::text ELSE credit END
          WHERE slug = $1
          RETURNING slug, statut, modifie_le`,
        [
          slug,
          d.titre ?? null,
          d.chapo ?? null,
          d.contenu !== undefined ? JSON.stringify(d.contenu) : null,
          rubriqueId,
          d.type ?? null,
          d.urgent ?? null,
          d.meta_description ?? null,
          d.image_url !== undefined,
          d.image_url ?? null,
          d.image_alt !== undefined,
          d.image_alt ?? null,
          d.legende !== undefined,
          d.legende ?? null,
          d.credit !== undefined,
          d.credit ?? null,
        ],
      );
      return maj;
    });

    if (!lignes.rows.length) {
      // L'article existe et est visible, mais la RLS a filtré la ligne :
      // publié/retiré (ou brouillon d'autrui) → passer par le workflow.
      return erreur(
        "Modification impossible : article publié ou retiré — utilisez les actions du workflow (rectifier)",
        409,
      );
    }
    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ article: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}

export async function DELETE(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const { slug } = await params;
    await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const trouve = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [slug]);
      if (!trouve.rows.length) {
        throw Object.assign(new Error("Article introuvable"), { status: 404 });
      }
      await c.query(`SELECT supprimer_article($1)`, [trouve.rows[0].id]);
    });
    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ supprime: true });
  } catch (e) {
    return versHttp(e);
  }
}
