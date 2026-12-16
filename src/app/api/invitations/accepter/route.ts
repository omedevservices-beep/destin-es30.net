// =====================================================================
// /api/invitations/accepter — POST (candidat déjà inscrit via Supabase
// Auth) : RPC accepter_invitation — le profil est créé avec le rôle
// de l'invitation, au profit de auth.uid().
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaAccepter } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaAccepter.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ accepter_invitation: string }>(
        `SELECT accepter_invitation($1) AS accepter_invitation`,
        [parsed.data.jeton],
      ),
    );

    return json({ profil: { id: lignes.rows[0].accepter_invitation } });
  } catch (e) {
    return versHttp(e);
  }
}
