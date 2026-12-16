// =====================================================================
// POST /api/push/envoyer — composition d'envoi push manuel (direction).
// Insère un envoi en file (statut en_attente) puis déclenche le
// traitement (claim atomique + fréquence ≤1/h en base — voir0012).
// =====================================================================
import { z } from "zod";
import { avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { traiterFilePush } from "@/lib/server/push";

export const runtime = "nodejs";

const schemaEnvoi = z.object({
  titre: z.string().trim().min(3).max(120),
  message: z.string().trim().min(10).max(140),
  rubrique: z.string().regex(/^[a-z0-9-]+$/).optional(),
  urgent: z.boolean().default(false),
  lien: z.string().url().max(500).optional(),
});

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaEnvoi.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
    // Contrôle de rôle en RLS (authenticated)…
    const droit = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ est_direction: boolean }>(`SELECT est_direction() AS est_direction`),
    );
    if (!droit.rows[0].est_direction) {
      throw Object.assign(new Error("DROIT: envoi push réservé à la direction"), { code: "42501" });
    }

    // …puis écriture en service_role : push_envois n'a pas de politique
    // d'INSERT pour authenticated (file gérée par le service serveur).
    const envoi = await avecRole({ role: "service_role" }, (c) =>
      c.query<{ id: string }>(
        `INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
         VALUES ($1, $2, $3, $4, $5, 'en_attente')
         RETURNING id`,
        [d.rubrique ?? null, d.titre, d.message, d.lien ?? `${site}/`, d.urgent],
      ).then((r) => r.rows[0]),
    );

    // Traitement immédiat de la file (le service worker / web-push
    // pousse ensuite — mock en tests).
    const resultat = await traiterFilePush();

    return json({ envoi, file: resultat }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
