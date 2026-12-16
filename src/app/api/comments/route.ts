// =====================================================================
// /api/comments — GET (approuvés, par article, paginé) · POST (dépôt).
//   GET `statut=` : filtrage par statut — RÉSERVÉ modérateur+ (sinon403).
//   POST : LECTEUR CONNECTÉ UNIQUEMENT (JWT exigé) — le nom vient du
//   profil, jamais du formulaire.
// La pré-modération par rubrique et l'anti-spam vivent en base
// (RPC deposer_commentaire) — la route ne fait que relayer.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT, sessionExigee } from "@/lib/server/jwt";
import { empreinteIp } from "@/lib/server/rate-limit";
import { schemaCommentaireCreer } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const article = url.searchParams.get("article") ?? "";
    const page = Math.min(Math.max(Number(url.searchParams.get("page") ?? 1) || 1, 1), 500);
    const limite = Math.min(Math.max(Number(url.searchParams.get("limite") ?? 20) || 20, 1), 50);
    const statutFiltre = url.searchParams.get("statut");
    const statutsValides = ["en_attente", "approuve", "refuse", "signale", "masque"];
    const session = await lireJWT(requete);

    // `statut=` = consultation de modération → modérateur+ requis ;
    // `article` devient optionnel (vue globale de la rédaction).
    const modeModeration = statutFiltre !== null;
    if (modeModeration) {
      if (!statutFiltre || !statutsValides.includes(statutFiltre)) return erreur("Statut invalide", 400);
      if (!session) return erreur("Authentification requise", 401);
      const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
        c.query<{ est_moderateur: boolean }>(`SELECT est_moderateur() AS est_moderateur`),
      );
      if (!droit.rows[0].est_moderateur) return erreur("Modération réservée à la rédaction", 403);
    } else if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article)) {
      return erreur("Paramètre « article » (slug) requis", 400);
    }

    const statut = statutFiltre ?? "approuve";

    if (modeModeration && !article) {
      // Vue globale de modération (tous articles). Droit déjà vérifié en
      // RLS ci-dessus ; lecture en service_role : la file doit voir les
      // brouillons/retirés aussi (RLS articles les exclurait du JOIN).
      const service = { role: "service_role" as const };
      const lignes = await avecRole(service, (c) =>
        c.query(
          `SELECT cm.id, cm.contenu, cm.statut, cm.cree_le, cm.parent_id, cm.motif,
                  p.nom_complet AS auteur, a.slug AS article_slug
             FROM commentaires cm
             JOIN profiles p ON p.id = cm.auteur_id
             JOIN articles a ON a.id = cm.article_id
            WHERE cm.statut = $1
            ORDER BY cm.cree_le DESC
            LIMIT $2 OFFSET $3`,
          [statut, limite, (page - 1) * limite],
        ),
      );
      const total = await avecRole(service, (c) =>
        c.query<{ n: string }>(`SELECT count(*) AS n FROM commentaires WHERE statut = $1`, [statut]),
      );
      return json({ commentaires: lignes.rows, total: Number(total.rows[0].n), page, limite });
    }

    // Lecture publique en anon : seuls les statuts demandés sortent (RLS).
    const resultat = await avecRole({ role: "anon" }, async (c) => {
      const a = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [article]);
      if (!a.rows.length) return null;

      const lignes = await c.query(
        `SELECT cm.id, cm.contenu, cm.statut, cm.cree_le, cm.parent_id, cm.motif,
                p.nom_complet AS auteur
           FROM commentaires cm
           JOIN profiles p ON p.id = cm.auteur_id
          WHERE cm.article_id = $1 AND cm.statut = $4
          ORDER BY cm.cree_le ASC
          LIMIT $2 OFFSET $3`,
        [a.rows[0].id, limite, (page - 1) * limite, statut],
      );
      const total = await c.query<{ n: string }>(
        `SELECT count(*) AS n FROM commentaires WHERE article_id = $1 AND statut = $2`,
        [a.rows[0].id, statut],
      );
      return { commentaires: lignes.rows, total: Number(total.rows[0].n) };
    });

    if (!resultat) return erreur("Article introuvable", 404);
    return json({ ...resultat, page, limite });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaCommentaireCreer.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;
    const ip = empreinteIp(requete);

    const resultat = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const a = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [d.article]);
      if (!a.rows.length) {
        throw Object.assign(new Error("VALIDATION: article indisponible"), { code: "22023" });
      }
      if (d.parent) {
        const parent = await c.query<{ id: string }>(
          `SELECT id FROM commentaires WHERE id = $1 AND article_id = $2 AND statut = 'approuve'`,
          [d.parent, a.rows[0].id],
        );
        if (!parent.rows.length) {
          throw Object.assign(new Error("VALIDATION: commentaire parent introuvable"), { code: "22023" });
        }
      }
      const dep = await c.query<{ deposer_commentaire: string }>(
        `SELECT deposer_commentaire($1, $2, $3::uuid, $4) AS deposer_commentaire`,
        [a.rows[0].id, d.contenu, d.parent ?? null, ip],
      );
      const id = dep.rows[0].deposer_commentaire;
      const lu = await c.query<{ id: string; statut: string; cree_le: Date }>(
        `SELECT id, statut, cree_le FROM commentaires WHERE id = $1`,
        [id],
      );
      return lu.rows[0];
    });

    return json({ commentaire: resultat }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
