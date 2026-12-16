// =====================================================================
// /api/users/[id] — PATCH (directeur général SEULEMENT, via RPC) :
//   desactiver (+motif obligatoire) · reactiver · changer_role ·
//   debannir (levée du bannissement de commentaire, RPC)
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaUserMaj } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function PATCH(
  requete: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaUserMaj.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      if (d.action === "desactiver") {
        await c.query(`SELECT desactiver_utilisateur($1, $2)`, [id, d.motif]);
      } else if (d.action === "reactiver") {
        await c.query(`SELECT reactiver_utilisateur($1)`, [id]);
      } else if (d.action === "debannir") {
        await c.query(`SELECT debannir_utilisateur($1, $2)`, [id, d.motif ?? null]);
      } else {
        await c.query(`SELECT changer_role_utilisateur($1, $2)`, [id, d.role]);
      }
    });

    return json({ utilisateur: { id, action: d.action } });
  } catch (e) {
    return versHttp(e);
  }
}
