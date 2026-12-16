// =====================================================================
// /api/comments/[id]/signaler — POST : signalement d'un commentaire
// approuvé (cahier : « par les lecteurs » → compte connecté), quota
//10 /10 min par IP, seuil de3 signalements → file de modération.
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaSignalement } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request, { params }: { params: Promise<{ id: string }> }): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const { id } = await params;

    const parsed = schemaSignalement.safeParse((await requete.json().catch(() => ({}))) ?? {});
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const ip = empreinteIp(requete);
    const statut = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const ok = await consommerQuota(c, "signalements", ip, 10, 10);
      if (!ok) {
        throw Object.assign(new Error("FREQUENCE: trop de signalements, réessayez plus tard"), {
          code: "55000",
        });
      }
      await c.query(`SELECT signaler_commentaire($1, $2)`, [id, ip]);
      const lu = await c.query<{ statut: string; signalements: number }>(
        `SELECT statut, signalements FROM commentaires WHERE id = $1`,
        [id],
      );
      return lu.rows[0] ?? null;
    });

    if (!statut) return erreur("Commentaire introuvable", 404);
    return json({ statut: statut.statut, signalements: statut.signalements });
  } catch (e) {
    return versHttp(e);
  }
}
