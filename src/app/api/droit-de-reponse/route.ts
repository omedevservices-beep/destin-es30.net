// =====================================================================
// /api/droit-de-reponse — art.4 :
//   · POST  (public)  : dépôt Zod + honeypot + quota3/h → « recue »
//   · GET   (DG+REC)  : consultation (RLS est_direction + garde nette)
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaDroitReponse } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaDroitReponse.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    // Honeypot : robots remplissent le champ caché → faux succès.
    if (d.site && d.site.length > 0) {
      return json({ depose: true, statut: "recue" }, 201);
    }

    const ip = empreinteIp(requete);
    await avecRole({ role: "anon", ip }, async (c) => {
      const ok = await consommerQuota(c, "droit_reponse", ip, 3, 60);
      if (!ok) {
        throw Object.assign(new Error("FREQUENCE: dépôt déjà effectué, réessayez plus tard"), {
          code: "55000",
        });
      }

      let articleId: string | null = null;
      if (d.article_slug) {
        // RLS : seuls les articles visibles du visiteur sont acceptés.
        const arts = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [
          d.article_slug,
        ]);
        if (arts.rows.length === 0) {
          throw Object.assign(new Error("VALIDATION: article introuvable"), { code: "22023" });
        }
        articleId = arts.rows[0].id;
      }

      // INSERT anonyme SANS RETURNING (RLS) — succès = rowCount.
      const r = await c.query(
        `INSERT INTO demandes_droit_reponse
           (demandeur_nom, organisation, contact, article_id, texte_demande, statut, empreinte_ip)
         VALUES ($1, $2, $3, $4, $5, 'recue', $6)`,
        [d.demandeur_nom, d.organisation ?? null, d.contact, articleId, d.texte_demande, ip],
      );
      if (r.rowCount !== 1) {
        throw Object.assign(new Error("VALIDATION: dépôt refusé"), { code: "22023" });
      }
    });

    return json({ depose: true, statut: "recue" }, 201);
  } catch (e) {
    return versHttp(e);
  }
}

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const url = new URL(requete.url);
    const statut = url.searchParams.get("statut") ?? undefined;
    const statutsValides = ["recue", "en_cours", "traitee", "publiee", "rejettee"];
    if (statut && !statutsValides.includes(statut)) {
      return erreur("Statut invalide", 400);
    }

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: réservée à la direction"), { code: "42501" });
      }
      return c.query(
        `SELECT id, demandeur_nom, organisation, contact, article_id, texte_demande,
                statut, reponse_publiee, motif_rejet, traite_le, cree_le
           FROM demandes_droit_reponse
          WHERE ($1::text IS NULL OR statut = $1)
          ORDER BY cree_le DESC
          LIMIT 100`,
        [statut ?? null],
      );
    });

    return json({ demandes: lignes.rows });
  } catch (e) {
    return versHttp(e);
  }
}
