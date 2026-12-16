// =====================================================================
// /api/users/inviter — POST (directeur général SEULEMENT, via RPC
// inviter_utilisateur) : émet un jeton d'invitation valable72 h.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaInviter } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaInviter.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ inviter_utilisateur: string }>(
        `SELECT inviter_utilisateur($1, $2, $3) AS inviter_utilisateur`,
        [d.email, d.role, d.nom ?? null],
      ),
    );

    const jeton = lignes.rows[0].inviter_utilisateur;
    return json(
      {
        invitation: true,
        jeton,
        // En prod, le jeton part par e-mail. L'invité s'inscrit d'abord
        // (Supabase Auth) puis appelle :
        //   POST /api/invitations/accepter  { "jeton": "…" }
        // avec SON propre Bearer (auth.uid() fait foi).
        expire_le: new Date(Date.now() + 72 * 3600_000).toISOString(),
      },
      201,
    );
  } catch (e) {
    return versHttp(e);
  }
}
