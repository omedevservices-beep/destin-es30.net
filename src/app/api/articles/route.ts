// =====================================================================
// /api/articles — liste + création.
//   GET  : public (publiés seuls via RLS) ; avec JWT, la RLS laisse
//          aussi voir ses brouillons / la direction voit tout.
//   POST : rédaction uniquement (RLS : statut brouillon imposé).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { masquerCompteAuteur } from "@/lib/signature";
import { schemaArticleCreer, schemaPagination } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const parsed = schemaPagination.safeParse({
      page: url.searchParams.get("page") ?? undefined,
      limite: url.searchParams.get("limite") ?? undefined,
      rubrique: url.searchParams.get("rubrique") ?? undefined,
    });
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const session = await lireJWT(requete);
    const rev = session ? { role: "authenticated" as const, sub: session.sub } : { role: "anon" as const };
    const { page, limite, rubrique } = parsed.data;
    const decalage = (page - 1) * limite;

    const articles = await avecRole(rev, (c) =>
      c.query(
        `SELECT a.id, a.slug, a.titre, a.chapo, a.type, a.urgent, a.vues, a.statut,
                a.publie_le, a.rectifie_le, a.cree_le, a.modifie_le,
                r.slug AS rubrique_slug, r.nom AS rubrique_nom,
                p.nom_complet AS auteur_nom
           FROM articles a
           JOIN rubriques r ON r.id = a.rubrique_id
           LEFT JOIN profiles p ON p.id = a.auteur_id
          WHERE ($3::text IS NULL OR r.slug = $3)
          ORDER BY a.publie_le DESC NULLS LAST, a.cree_le DESC
          LIMIT $1 OFFSET $2`,
        [limite, decalage, rubrique ?? null],
      ),
    );

    return json({
      // Visiteur non connecté : ni nom ni identifiant du compte auteur (2026-12-25)
      articles: session ? articles.rows : articles.rows.map(masquerCompteAuteur),
      page,
      limite,
      total: articles.rows.length === limite ? page * limite + 1 : decalage + articles.rows.length,
    });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const parsed = schemaArticleCreer.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const rub = await c.query<{ id: string }>(`SELECT id FROM rubriques WHERE slug = $1 AND actif`, [
        d.rubrique,
      ]);
      if (!rub.rows.length) {
        throw Object.assign(new Error("VALIDATION: rubrique inconnue"), { code: "22023" });
      }
      return c.query<{ slug: string; statut: string }>(
        `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, type, urgent)
         SELECT $1, $2, $3, $4::jsonb, $5, $6, 'brouillon', $7, $8
         RETURNING slug, statut`,
        [
          slugUnique(d.titre),
          d.titre,
          d.chapo,
          JSON.stringify(d.contenu ?? null),
          rub.rows[0].id,
          session.sub,
          d.type,
          d.urgent,
        ],
      );
    });

    return json({ article: lignes.rows[0] }, 201);
  } catch (e) {
    return versHttp(e);
  }
}

/** Slug stable et unique à partir du titre (+ suffixe court). */
function slugUnique(titre: string): string {
  const base = titre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "article"}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}
