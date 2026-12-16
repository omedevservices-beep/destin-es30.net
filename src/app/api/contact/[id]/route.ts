// =====================================================================
// /api/contact/[id] — PATCH (direction) : marque un message lu / non lu.
// Seule la colonne `lu` est modifiable (droit de colonne + RLS, 0025) :
// le contenu d'un message reçu ne peut jamais être altéré.
// =====================================================================
import { z } from "zod";
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { lireJWT } from "@/lib/server/jwt";

export const runtime = "nodejs";

const schemaLu = z.object({ lu: z.boolean() });

export async function PATCH(
  requete: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  try {
    const { id } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(id)) return erreur("Identifiant invalide", 400);

    const parsed = schemaLu.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);

    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ ok: boolean }>(`SELECT est_direction() AS ok`);
      if (!droit.rows[0].ok) {
        throw Object.assign(new Error("DROIT: réservée à la direction"), { code: "42501" });
      }
      return c.query(`UPDATE messages_contact SET lu = $2 WHERE id = $1 RETURNING id, lu`, [id, parsed.data.lu]);
    });
    if (lignes.rows.length === 0) return erreur("Message introuvable", 404);
    return json({ message: lignes.rows[0] });
  } catch (e) {
    return versHttp(e);
  }
}
