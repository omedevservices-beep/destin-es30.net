// =====================================================================
// /api/newsletter/unsubscribe — GET ?token= (public) : désabonnement
// en un clic (RPC desabonner_newsletter).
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

    await anon((c) => c.query(`SELECT desabonner_newsletter($1)`, [parsed.data.token]));

    // Idempotent : le lien reste valide plusieurs fois (RPC void).
    return json({ desabonne: true });
  } catch (e) {
    return versHttp(e);
  }
}
