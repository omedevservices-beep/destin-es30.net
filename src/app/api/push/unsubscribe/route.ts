// =====================================================================
// /api/push/unsubscribe — POST : désabonnement en un clic (la
// possession de l'endpoint suffit — RPC desabonner_push).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { schemaDesabonnementPush } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaDesabonnementPush.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const session = await lireJWT(requete);
    const rev = session
      ? { role: "authenticated" as const, sub: session.sub }
      : { role: "anon" as const };

    const lignes = await avecRole(rev, (c) =>
      c.query<{ desabonner_push: boolean }>(`SELECT desabonner_push($1) AS desabonner_push`, [
        parsed.data.endpoint,
      ]),
    );

    return json({ desabonne: lignes.rows[0].desabonner_push });
  } catch (e) {
    return versHttp(e);
  }
}
