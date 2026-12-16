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
    // Défense en profondeur : on ne redirige JAMAIS vers un autre domaine.
    // Seul le chemin du lien est conservé (/article/…), toujours ouvert sur
    // CE site : un lien enregistré avec une ancienne adresse (localhost,
    // autre nom de domaine) mène quand même au bon article, et un lien
    // extérieur glissé en base ne peut pas servir de redirection ouverte.
    const cible = new URL(lien, requete.url);
    const chemin = cible.pathname.startsWith("/") && !cible.pathname.startsWith("//") ? cible.pathname : "/";
    return Response.redirect(new URL(chemin + cible.search, requete.url), 302);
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
