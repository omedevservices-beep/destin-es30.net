// =====================================================================
// /api/newsletter/subscribe — POST : double opt-in (V1) — Zod e-mail,
// honeypot, quota5/h, jeton unique. En local la réponse porte le lien
// de confirmation ; en prod il part par e-mail (voir README).
// =====================================================================
import { randomBytes } from "node:crypto";
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { schemaNewsletterInscription } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaNewsletterInscription.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const ip = empreinteIp(requete);
    const jeton = randomBytes(32).toString("base64url");
    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";

    // Honeypot : robot → faux succès, aucune écriture.
    if (d.site && d.site.length > 0) {
      return json({ inscrit: true, message: "Vérifiez votre boîte de réception." }, 201);
    }

    await avecRole({ role: "anon", ip }, async (c) => {
      const ok = await consommerQuota(c, "newsletter", ip, 5, 60);
      if (!ok) {
        throw Object.assign(new Error("FREQUENCE: trop d'inscriptions, réessayez plus tard"), {
          code: "55000",
        });
      }
      try {
        // INSERT anonyme SANS RETURNING (RLS).
        await c.query(
          `INSERT INTO newsletter_abonnes (email, statut, token, empreinte_ip)
           VALUES ($1, 'en_attente', $2, $3)`,
          [d.email.toLowerCase(), jeton, ip],
        );
      } catch (e) {
        // Déjà inscrit → réponse identique (pas d'énumération d'e-mails).
        if ((e as { code?: string }).code !== "23505") throw e;
      }
    });

    return json(
      {
        inscrit: true,
        message: "Vérifiez votre boîte de réception pour confirmer votre inscription.",
        lien_confirmation: `${site}/api/newsletter/confirm?token=${jeton}`,
      },
      201,
    );
  } catch (e) {
    return versHttp(e);
  }
}
