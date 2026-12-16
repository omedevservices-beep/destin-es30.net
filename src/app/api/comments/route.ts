// =====================================================================
// /api/comments — commentaires ouverts à tous (refonte du 16/12/2026).
//
//  GET public  : ?article=<slug> → commentaires APPROUVÉS de l'article
//                (nom du compte ou pseudonyme du visiteur, rien d'autre).
//  GET gestion : ?statut=tous|en_attente|approuve|refuse|signale|masque
//                (+ q, article, page, limite) → modérateur+ uniquement :
//                tous les commentaires, compteurs par statut, articles.
//  POST        : dépôt par un visiteur (nom ou pseudonyme) OU un compte.
//                Protections : origine du site, robots, piège invisible,
//                jeton signé + délai minimal, quotas par IP et par
//                visiteur, contrôle du texte en base, modération AVANT
//                publication (statut imposé par la base).
// =====================================================================
import { avecDroitsServeur, avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { provientDuSite } from "@/lib/server/origine";
import { estRobot } from "@/lib/server/vues";
import { empreinteAuteur, verifierJetonCommentaire } from "@/lib/server/commentaires";
import { schemaCommentaireCreer } from "@/lib/server/zod";

export const runtime = "nodejs";

const STATUTS = ["en_attente", "approuve", "refuse", "signale", "masque"] as const;

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const article = url.searchParams.get("article") ?? "";
    const page = Math.min(Math.max(Number(url.searchParams.get("page") ?? 1) || 1, 1), 500);
    const limite = Math.min(Math.max(Number(url.searchParams.get("limite") ?? 20) || 20, 1), 50);
    const statutFiltre = url.searchParams.get("statut");

    // ---------- Vue de gestion (rédaction) ----------
    if (statutFiltre !== null) {
      if (statutFiltre !== "tous" && !(STATUTS as readonly string[]).includes(statutFiltre)) {
        return erreur("Statut invalide", 400);
      }
      if (article && !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article)) return erreur("Article invalide", 400);
      const session = await lireJWT(requete);
      if (!session) return erreur("Authentification requise", 401);
      const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
        c.query<{ m: boolean; d: boolean }>(`SELECT est_moderateur() AS m, est_direction() AS d`),
      );
      if (!droit.rows[0].m) return erreur("Gestion réservée à la rédaction", 403);

      // Recherche libre : nom de l'auteur ou texte du commentaire (motif échappé)
      const q = (url.searchParams.get("q") ?? "").trim().slice(0, 100);
      const motif = q ? `%${q.replace(/[\\%_]/g, (m) => `\\${m}`)}%` : null;

      // Lecture en service_role : la rédaction doit TOUT voir, y compris
      // les commentaires rejetés, signalés ou d'articles retirés.
      const resultat = await avecRole({ role: "service_role" }, async (c) => {
        const filtres = `
          ($1::text = 'tous' OR cm.statut = $1)
          AND ($2::text IS NULL OR a.slug = $2)
          AND ($3::text IS NULL OR cm.contenu ILIKE $3 OR coalesce(p.nom_complet, cm.auteur_nom) ILIKE $3)`;
        const params = [statutFiltre, article || null, motif];
        const lignes = await c.query(
          `SELECT cm.id, cm.contenu, cm.statut, cm.cree_le, cm.modifie_le, cm.parent_id, cm.motif,
                  cm.signalements, cm.contenu_original,
                  coalesce(p.nom_complet, cm.auteur_nom, 'Auteur inconnu') AS auteur,
                  (cm.auteur_id IS NULL) AS visiteur,
                  p.role AS auteur_role,
                  mp.nom_complet AS modifie_par,
                  a.slug AS article_slug, a.titre AS article_titre, a.statut AS article_statut
             FROM commentaires cm
             JOIN articles a ON a.id = cm.article_id
             LEFT JOIN profiles p  ON p.id = cm.auteur_id
             LEFT JOIN profiles mp ON mp.id = cm.modifie_par
            WHERE ${filtres}
            ORDER BY cm.cree_le DESC
            LIMIT $4 OFFSET $5`,
          [...params, limite, (page - 1) * limite],
        );
        const total = await c.query<{ n: number }>(
          `SELECT count(*)::int AS n
             FROM commentaires cm
             JOIN articles a ON a.id = cm.article_id
             LEFT JOIN profiles p ON p.id = cm.auteur_id
            WHERE ${filtres}`,
          params,
        );
        // Répartition globale par statut (tableau de bord de la rubrique)
        const compteurs = await c.query<{ statut: string; n: number }>(
          `SELECT statut, count(*)::int AS n FROM commentaires GROUP BY statut`,
        );
        // Articles ayant reçu des commentaires (filtre par article)
        const articles = await c.query<{ slug: string; titre: string; n: number }>(
          `SELECT a.slug, a.titre, count(*)::int AS n
             FROM commentaires cm JOIN articles a ON a.id = cm.article_id
            GROUP BY a.slug, a.titre
            ORDER BY max(cm.cree_le) DESC
            LIMIT 200`,
        );
        const parStatut: Record<string, number> = Object.fromEntries(STATUTS.map((s) => [s, 0]));
        for (const l of compteurs.rows) parStatut[l.statut] = l.n;
        return {
          commentaires: lignes.rows,
          total: total.rows[0].n,
          compteurs: { ...parStatut, tous: Object.values(parStatut).reduce((x, y) => x + y, 0) },
          articles: articles.rows,
        };
      });
      return json({ ...resultat, page, limite, peut_gerer: droit.rows[0].d });
    }

    // ---------- Lecture publique ----------
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(article)) {
      return erreur("Paramètre « article » (slug) requis", 400);
    }
    // En anon : la RLS ne laisse sortir que les commentaires approuvés
    const resultat = await avecRole({ role: "anon" }, async (c) => {
      const a = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [article]);
      if (!a.rows.length) return null;
      const lignes = await c.query(
        // statut renvoyé comme avant (toujours « approuve » ici) : compatibilité
        `SELECT cm.id, cm.contenu, cm.cree_le, cm.parent_id, cm.statut,
                coalesce(p.nom_complet, cm.auteur_nom, 'Lecteur') AS auteur
           FROM commentaires cm
           LEFT JOIN profiles p ON p.id = cm.auteur_id
          WHERE cm.article_id = $1 AND cm.statut = 'approuve'
          ORDER BY cm.cree_le ASC
          LIMIT $2 OFFSET $3`,
        [a.rows[0].id, limite, (page - 1) * limite],
      );
      const total = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM commentaires WHERE article_id = $1 AND statut = 'approuve'`,
        [a.rows[0].id],
      );
      return { commentaires: lignes.rows, total: total.rows[0].n };
    });
    if (!resultat) return erreur("Article introuvable", 404);
    return json({ ...resultat, page, limite });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    // 1. Le formulaire doit venir d'une page de ce site, depuis un vrai navigateur
    if (!provientDuSite(requete)) return erreur("Origine refusée", 403);
    const agent = requete.headers.get("user-agent");
    if (estRobot(agent)) return erreur("Envoi automatisé refusé", 403);

    const parsed = schemaCommentaireCreer.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    // 2. Piège à robots : réponse de succès simulée, rien n'est enregistré
    if (d.site?.trim()) {
      return json({ commentaire: { id: crypto.randomUUID(), statut: "en_attente" } }, 201);
    }

    const ip = empreinteIp(requete);
    const empreinte = empreinteAuteur(ip, agent ?? "");
    if (!empreinte) return erreur("Commentaires momentanément indisponibles", 503);
    const session = await lireJWT(requete);

    // 3. Visiteur sans compte : jeton de formulaire + nom obligatoires
    if (!session) {
      if (!d.nom) return erreur("Indiquez votre nom ou un pseudonyme", 400);
      const etat = verifierJetonCommentaire(d.article, d.jeton, d.t);
      if (etat === "trop_tot") return erreur("Prenez quelques secondes pour relire avant d'envoyer", 400);
      if (etat === "expire") return erreur("La page est ouverte depuis trop longtemps : rechargez-la puis renvoyez", 400);
      if (etat !== "ok") return erreur("Formulaire invalide : rechargez la page", 403);
    }

    const resultat = await avecRole(
      session ? { role: "authenticated", sub: session.sub } : { role: "anon" },
      async (c) => {
        // 4. Quota par adresse IP (en plus des quotas par visiteur en base)
        if (!(await consommerQuota(c, "commentaire_ip", ip, 6, 10))) {
          throw Object.assign(new Error("FREQUENCE: trop de commentaires depuis votre connexion — réessayez plus tard"), { code: "55000" });
        }
        const a = await c.query<{ id: string }>(`SELECT id FROM articles WHERE slug = $1`, [d.article]);
        if (!a.rows.length) {
          throw Object.assign(new Error("VALIDATION: article indisponible"), { code: "22023" });
        }
        let id: string;
        if (session) {
          // Compte connecté : le nom vient du profil, jamais du formulaire
          const r = await c.query<{ id: string }>(
            `SELECT deposer_commentaire($1, $2, $3::uuid, $4) AS id`,
            [a.rows[0].id, d.contenu, d.parent ?? null, empreinte],
          );
          id = r.rows[0].id;
        } else {
          // Visiteur : fonction réservée au serveur (empreinte calculée ici)
          id = await avecDroitsServeur(c, async () => {
            const r = await c.query<{ id: string }>(
              `SELECT deposer_commentaire_visiteur($1, $2, $3, $4::uuid, $5) AS id`,
              [a.rows[0].id, d.nom, d.contenu, d.parent ?? null, empreinte],
            );
            return r.rows[0].id;
          });
        }
        return { id, statut: "en_attente" };
      },
    );
    return json({ commentaire: resultat }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
