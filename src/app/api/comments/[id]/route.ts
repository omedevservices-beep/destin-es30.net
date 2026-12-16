// =====================================================================
// /api/comments/[id] — gestion d'un commentaire par la rédaction.
//   PATCH  approuver · refuser(motif) · masquer(motif)  → modérateur+
//          (RPC moderer_commentaire)
//   PATCH  modifier(contenu) → direction (RPC modifier_commentaire,
//          l'original est conservé et la modification journalisée)
//   DELETE suppression définitive → direction (RPC supprimer_commentaire,
//          trace complète au journal d'audit avant effacement)
// Les droits sont vérifiés DANS les fonctions en base (rôle du compte).
// =====================================================================
import { z } from "zod";
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaModeration } from "@/lib/server/zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };
const reId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function PATCH(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!reId.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaModeration.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const resultat = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      if (d.action === "modifier") {
        await c.query(`SELECT modifier_commentaire($1, $2)`, [id, d.contenu]);
      } else {
        await c.query(`SELECT moderer_commentaire($1, $2, $3)`, [
          id,
          d.action,
          d.action === "approuver" ? null : d.motif,
        ]);
      }
      const lu = await c.query<{ id: string; statut: string; motif: string | null; contenu: string }>(
        `SELECT id, statut, motif, contenu FROM commentaires WHERE id = $1`,
        [id],
      );
      return lu.rows[0] ?? null;
    });

    if (!resultat) return erreur("Commentaire introuvable", 404);
    return json({ commentaire: resultat });
  } catch (e) {
    return versHttp(e);
  }
}

const schemaSuppression = z.object({ motif: z.string().trim().max(500).optional() }).nullable();

export async function DELETE(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!reId.test(id)) return erreur("Identifiant invalide", 400);
    const parsed = schemaSuppression.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const n = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const r = await c.query<{ n: number }>(`SELECT supprimer_commentaire($1, $2) AS n`, [
        id,
        parsed.data?.motif || null,
      ]);
      return r.rows[0].n;
    });
    return json({ supprimes: n });
  } catch (e) {
    return versHttp(e);
  }
}
