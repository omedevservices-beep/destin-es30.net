// =====================================================================
// /api/push/clic — GET ?envoi=&sub= : journalise le clic puis
// redirige vers l'article (lien porté par l'envoi).
// =====================================================================
import { anon } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { schemaClicPush } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const url = new URL(requete.url);
    const parsed = schemaClicPush.safeParse({
      envoi: url.searchParams.get("envoi") ?? "",
      sub: url.searchParams.get("sub") ?? undefined,
    });
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const lignes = await anon((c) =>
      c.query<{ journaliser_clic: string }>(`SELECT journaliser_clic($1, $2) AS journaliser_clic`, [
        parsed.data.envoi,
        parsed.data.sub ?? null,
      ]),
    );

    const lien = lignes.rows[0].journaliser_clic;
    // Défense en profondeur : on ne redirige que vers ce site (jamais vers un
    // domaine extérieur, même si un lien inattendu se trouvait en base).
    const cible = new URL(lien, requete.url);
    const origine = new URL(requete.url).origin;
    return Response.redirect(cible.origin === origine ? cible : new URL("/", requete.url), 302);
  } catch (e) {
    // Une redirection d'erreur en JSON : le navigateur affichera le message.
    const reponse = versHttp(e);
    if (reponse.status === 404 || reponse.status === 400) {
      const corps = await reponse.json();
      return json(corps, reponse.status);
    }
    return reponse;
  }
}
