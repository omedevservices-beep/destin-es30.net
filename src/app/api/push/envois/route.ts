// =====================================================================
// GET /api/push/envois — journal des envois push (direction) pour le
// back-office « Notifications » : envois + compte de destinataires.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`);
      if (!droit.rows[0].est_direction) {
        throw Object.assign(new Error("DROIT: journal des envois réservé à la direction"), {
          code: "42501",
        });
      }
      return c.query(
        `SELECT e.id, e.titre, e.chapo_140, e.rubrique, e.urgent, e.statut,
                e.cree_le, e.envoye_le, e.clics,
                a.slug AS article_slug,
                (SELECT count(*) FROM push_envois_destinataires d WHERE d.envoi_id = e.id) AS destinataires
           FROM push_envois e
           LEFT JOIN articles a ON a.id = e.article_id
          ORDER BY e.cree_le DESC
          LIMIT 50`,
      );
    });
    const abonnes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ n: string }>(`SELECT count(*)::text AS n FROM push_subscriptions WHERE actif`),
    );
    // Détail des abonnés SANS les secrets (endpoint/p256dh/auth exclus).
    const detail = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query(
        `SELECT id, appareil, rubriques, urgent, actif, cree_le
           FROM push_subscriptions
          ORDER BY cree_le DESC
          LIMIT 50`,
      ),
    );
    return json({
      envois: lignes.rows,
      abonnes: Number(abonnes.rows[0].n),
      abonnesDetail: detail.rows,
    });
  } catch (e) {
    return versHttp(e);
  }
}
