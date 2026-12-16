// =====================================================================
// /api/newsletter/confirm — GET ?token= (public) : confirme
// l'abonnement (RPC confirmer_newsletter, double opt-in).
// =====================================================================
import { anon } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { z } from "zod";

export const runtime = "nodejs";

const schemaToken = z.object({ token: z.string().min(20).max(200) });

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const parsed = schemaToken.safeParse({ token: url.searchParams.get("token") ?? "" });
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const lignes = await anon((c) =>
      c.query<{ confirmer_newsletter: string }>(`SELECT confirmer_newsletter($1) AS confirmer_newsletter`, [
        parsed.data.token,
      ]),
    );

    return json({ confirme: true, email: lignes.rows[0].confirmer_newsletter });
  } catch (e) {
    return versHttp(e);
  }
}
