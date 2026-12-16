// =====================================================================
// /api/articles/[slug]/vue — POST : compte une lecture réelle.
//
// Filtres successifs (durcissement 16/12/2026) :
//  · appel venant du site lui-même (Sec-Fetch-Site / Origin) ;
//  · navigateur réel (robots déclarés ignorés) ;
//  · jeton signé délivré avec la page, présenté après 5 s de lecture ;
//  · quota par adresse IP : 60 vues / 10 min (lecteurs derrière une même
//    box ou un même opérateur mobile restent comptés) ;
//  · une vue par visiteur, par article et par jour (base, migration 0026).
// Les refus « silencieux » (robot, doublon) répondent 202 sans détail,
// pour ne rien apprendre à un script qui teste le système.
// =====================================================================
import { z } from "zod";
import { avecDroitsServeur, anon } from "@/lib/server/db";
import { erreur, json, versHttp } from "@/lib/server/http";
import { consommerQuota, empreinteIp } from "@/lib/server/rate-limit";
import { empreinteVisiteur, estRobot, verifierJeton } from "@/lib/server/vues";

export const runtime = "nodejs";

const schemaVue = z.object({
  jeton: z.string().regex(/^[0-9a-f]{64}$/),
  t: z.number().int().positive(),
});

/** Vrai si la requête vient d'une page de ce site (et non d'un autre site). */
function provientDuSite(requete: Request): boolean {
  const site = requete.headers.get("sec-fetch-site");
  if (site) return site === "same-origin";
  const origine = requete.headers.get("origin");
  if (!origine) return false;
  try {
    return new URL(origine).host === new URL(requete.url).host
      || new URL(origine).host === requete.headers.get("host");
  } catch {
    return false;
  }
}

export async function POST(requete: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  try {
    const { slug } = await params;
    if (!slug || slug.length > 200) return erreur("Slug absent", 400);
    if (!provientDuSite(requete)) return erreur("Origine refusée", 403);

    const agent = requete.headers.get("user-agent");
    if (estRobot(agent)) return json({ compte: false }, 202);

    const parsed = schemaVue.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreur("Jeton absent", 400);
    const etat = verifierJeton(slug, parsed.data.jeton, parsed.data.t);
    if (etat === "invalide") return erreur("Jeton invalide", 403);
    if (etat !== "ok") return json({ compte: false }, 202);

    const ip = empreinteIp(requete);
    const jour = new Date().toLocaleDateString("fr-CA", { timeZone: "Africa/Kinshasa" });
    const empreinte = empreinteVisiteur(ip, agent ?? "", jour);
    if (!empreinte) return json({ compte: false }, 202);

    const vues = await anon(async (c) => {
      if (!(await consommerQuota(c, "vues_ip", ip, 60, 10))) return null;
      return avecDroitsServeur(c, async () => {
        const r = await c.query<{ v: number }>(`SELECT incrementer_vue($1, $2) AS v`, [slug, empreinte]);
        return r.rows[0].v;
      });
    });
    if (vues === null) return json({ compte: false }, 202);
    return json({ compte: true, vues });
  } catch (e) {
    return versHttp(e);
  }
}
