// =====================================================================
// POST /api/auth/connexion — authentifie un compte (GoTrue en prod,
// comptes_locaux en local/tests) et retourne le JWT + le profil.
// Quota5 tentatives /60 min par IP (anti force brute).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { connecter, modeAuth, type ReponseConnexion } from "@/lib/server/auth";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaConnexion } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaConnexion.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const { email, mot_de_passe } = parsed.data;

    const ip = empreinteIp(requete);
    const ok = await avecRole({ role: "anon" }, (c) =>
      consommerQuota(c, "connexion", ip, 5, 60),
    );
    if (!ok) return erreur("Trop de tentatives — réessayez dans une minute", 429);

    const resultat: ReponseConnexion = await connecter(email.trim(), mot_de_passe);
    return json({
      token: resultat.token,
      refresh_token: resultat.refresh_token ?? null,
      session: {
        id: resultat.session.id,
        nom_complet: resultat.session.nom_complet,
        email: resultat.session.email,
        role: resultat.session.role,
      },
      mode: modeAuth(),
    });
  } catch (e) {
    return versHttp(e);
  }
}
