// =====================================================================
// /api/push/subscribe — POST : enregistrement d'un abonnement push.
// Zod strict, quota10 /10 min par IP, upsert via RPC (l'endpoint est
// la capacité : pas de RETURNING — la ligne reste invisible du client).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaAbonnementPush } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaAbonnementPush.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const session = await lireJWT(requete);
    const rev = session
      ? { role: "authenticated" as const, sub: session.sub }
      : { role: "anon" as const };
    const ip = empreinteIp(requete);

    await avecRole(rev, async (c) => {
      const ok = await consommerQuota(c, "push_abonnement", ip, 10, 10);
      if (!ok) {
        throw Object.assign(new Error("FREQUENCE: trop d'abonnements, réessayez plus tard"), {
          code: "55000",
        });
      }
      await c.query(`SELECT enregistrer_abonnement($1, $2, $3, $4::text[], $5, $6)`, [
        d.endpoint,
        d.p256dh,
        d.auth,
        d.rubriques,
        d.urgent,
        d.appareil ?? null,
      ]);
    });

    return json({ abonne: true });
  } catch (e) {
    return versHttp(e);
  }
}
