// =====================================================================
// POST /api/auth/oubli — demande de réinitialisation du mot de passe.
// Réponse TOUJOURS générique (pas d'énumération de comptes).
// GoTrue (prod) envoie l'e-mail ; mode local sans SMTP renvoie le
// jeton hors production (tests / e2e / développement).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { demanderReinitialisation, modeAuth } from "@/lib/server/auth";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaOublie } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaOublie.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const ip = empreinteIp(requete);
    const ok = await avecRole({ role: "anon" }, (c) =>
      consommerQuota(c, "mot_de_passe_oublie", ip, 5, 60),
    );
    if (!ok) return erreur("Trop de demandes — réessayez plus tard", 429);

    const resultat = await demanderReinitialisation(parsed.data.email.trim());
    return json({
      ok: true,
      message: "Si un compte correspond, un e-mail de réinitialisation a été envoyé.",
      ...(resultat.jeton ? { jeton: resultat.jeton, mode: modeAuth() } : {}),
    });
  } catch (e) {
    return versHttp(e);
  }
}
