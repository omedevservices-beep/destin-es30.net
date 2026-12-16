// =====================================================================
// /api/contact
//  · POST (public) — formulaire « Écrivez-nous ».
//  · GET  (direction : DG + rédacteur en chef) — boîte de réception de
//    l'espace rédaction (?filtre=non_lus|tous), 100 derniers messages.
// Honeypot `site` (robot → dépôt simulé), quota3/h, écriture via RLS
// d'insertion contrôlée ; lecture = direction (admin).
// =====================================================================
import { avecRole } from "@/lib/server/db";
import { lireJWT } from "@/lib/server/jwt";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaContact } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaContact.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const ip = empreinteIp(requete);
    const ok = await avecRole({ role: "anon" }, (c) =>
      consommerQuota(c, "contact", ip, 3, 60),
    );
    if (!ok) return erreur("Trop de messages — réessayez dans une heure", 429);

    // Honeypot : réponse de succès sans écriture (le robot croit avoir envoyé).
    if (d.site?.trim()) return json({ ok: true, message: "Message envoyé." }, 201);

    await avecRole({ role: "anon" }, (c) =>
      c.query(`INSERT INTO messages_contact (nom, email, sujet, message) VALUES ($1, $2, $3, $4)`, [
        d.nom,
        d.email,
        d.sujet,
        d.message,
      ]),
    );
    return json({ ok: true, message: "Message envoyé — la rédaction vous répondra." }, 201);
  } catch (e) {
    return versHttp(e);
  }
}

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await lireJWT(requete);
    if (!session) return erreur("Authentification requise", 401);
    const nonLus = new URL(requete.url).searchParams.get("filtre") === "non_lus";

    const resultat = await avecRole({ role: "authenticated", sub: session.sub }, async (c) => {
      const droit = await c.query<{ ok: boolean }>(`SELECT est_direction() AS ok`);
      if (!droit.rows[0].ok) {
        throw Object.assign(new Error("DROIT: réservée à la direction"), { code: "42501" });
      }
      // La RLS (messages_contact_select = est_direction) fait foi en plus du contrôle ci-dessus
      const lignes = await c.query(
        `SELECT id, nom, email, sujet, message, lu, cree_le
           FROM messages_contact
          WHERE ($1::boolean IS FALSE OR lu = false)
          ORDER BY cree_le DESC
          LIMIT 100`,
        [nonLus],
      );
      const compte = await c.query<{ n: number }>(
        `SELECT count(*)::int AS n FROM messages_contact WHERE lu = false`,
      );
      return { messages: lignes.rows, non_lus: compte.rows[0].n };
    });
    return json(resultat);
  } catch (e) {
    return versHttp(e);
  }
}
