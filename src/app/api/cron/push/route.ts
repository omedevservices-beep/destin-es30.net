// =====================================================================
// /api/cron/push — POST (secret x-cron-secret) :
//   { "action": "traiter" }  → traite la file push (défaut)
//   { "action": "hygiene" }  → purge les abonnements inactifs >60 j
// En prod, déclenché par pg_net / Edge Function ; en local, à la main
// ou par le cron. Le secret est comparé en temps constant.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { secretCronValide } from "@/lib/server/cron-secret";
import { erreur, json, versHttp } from "@/lib/server/http";
import { traiterFilePush } from "@/lib/server/push";
import { invaliderContenuPublic } from "@/lib/server/cache-public";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    if (!secretCronValide(requete)) return erreur("Secret de cron invalide", 401);

    const corps = (await requete.json().catch(() => ({}))) as { action?: string };
    const action = corps.action ?? "traiter";

    if (action === "hygiene") {
      const lignes = await avecRole({ role: "service_role" }, (c) =>
        c.query<{ purger_abonnements_push: number }>(`SELECT purger_abonnements_push() AS purger_abonnements_push`),
      );
      return json({ action, purges: lignes.rows[0].purger_abonnements_push });
    }

    if (action !== "traiter") return erreur("Action inconnue (traiter | hygiene)", 400);

    const stats = await traiterFilePush();
    invaliderContenuPublic(); // le public voit la modification au clic suivant
    return json({ action, ...stats });
  } catch (e) {
    return versHttp(e);
  }
}
