// =====================================================================
// POST /api/comments/[id]/bannir — bannissement de l'auteur d'un
// commentaire (RPC bannir_auteur — modérateur+, motif obligatoire).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaMotif } from "@/lib/server/zod";

export const runtime = "nodejs";

type Params = { params: Promise<{ id: string }> };

export async function POST(requete: Request, { params }: Params): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaMotif.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query(`SELECT bannir_auteur($1, $2)`, [id, parsed.data.motif]),
    );
    return json({ banni: true });
  } catch (e) {
    return versHttp(e);
  }
}
