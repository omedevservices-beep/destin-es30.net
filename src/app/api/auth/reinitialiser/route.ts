// =====================================================================
// POST /api/auth/reinitialiser — valide le jeton et définit le nouveau
// mot de passe (mode local : comptes_locaux ; mode GoTrue : /verify +
// /user).
// =====================================================================
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { reinitialiserMdp } from "@/lib/server/auth";
import { schemaReinitialiser } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaReinitialiser.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    await reinitialiserMdp(parsed.data.jeton, parsed.data.mot_de_passe, parsed.data.email);
    return json({ ok: true, message: "Mot de passe réinitialisé — connectez-vous." });
  } catch (e) {
    return versHttp(e);
  }
}
