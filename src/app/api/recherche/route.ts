// =====================================================================
// /api/recherche — GET q,page : plein texte (FTS + pg_trgm) via la RPC
// rechercher_articles, qui ne retourne QUE des articles publiés.
// Pagination par curseur clé (publie_le, id) : page1 sans curseur,
// page suivante avec avant_le/avant_id du dernier article de la page.
// =====================================================================
import { anon } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { schemaRecherche } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const parsed = schemaRecherche.safeParse({
      q: url.searchParams.get("q") ?? "",
      page: url.searchParams.get("page") ?? undefined,
      limite: url.searchParams.get("limite") ?? undefined,
    });
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const { q, page, limite } = parsed.data;

    const avantLe = url.searchParams.get("avant_le");
    const avantId = url.searchParams.get("avant_id");
    if ((avantLe && !avantId) || (!avantLe && avantId)) {
      return erreur("Curseur incomplet (avant_le + avant_id)", 400);
    }

    const lignes = await anon((c) =>
      c.query(
        `SELECT a.slug, a.titre, a.chapo, a.type, a.vues, a.publie_le, a.id,
                a.image_url, a.rectifie_le, a.urgent,
                r.slug AS rubrique_slug, r.nom AS rubrique_nom
           FROM rechercher_articles($1, $2, $3::timestamptz, $4::uuid) AS a
           JOIN rubriques r ON r.id = a.rubrique_id`,
        [q, limite, avantLe ?? null, avantId ?? null],
      ),
    );

    const articles = lignes.rows;
    const dernier = articles[articles.length - 1];
    return json({
      articles,
      page,
      curseur:
        articles.length === limite && dernier
          ? { avant_le: dernier.publie_le, avant_id: dernier.id }
          : null,
    });
  } catch (e) {
    return versHttp(e);
  }
}
