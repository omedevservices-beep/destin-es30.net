// =====================================================================
// /api/comments/[id] — PATCH : modération (modérateur+).
//   approuver · refuser(motif) · masquer(motif) — RPC moderer_commentaire.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaModeration } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function PATCH(requete: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;

    const parsed = schemaModeration.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const resultat = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      await c.query(`SELECT moderer_commentaire($1, $2, $3)`, [
        id,
        d.action,
        d.action === "approuver" ? null : d.motif,
      ]);
      const lu = await c.query<{ id: string; statut: string; motif: string | null }>(
        `SELECT id, statut, motif FROM commentaires WHERE id = $1`,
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
