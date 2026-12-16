// =====================================================================
// Quotas anti-abus par empreinte IP (table rate_limits + fonction
// consommer_quota, SECURITY DEFINER). Fenêtre fixe : p_minutes.
//
// Sécurité (audit du 16/12/2026) :
//  · la fonction n'est plus exécutable par anon/authenticated (migration
//    0024) : elle est appelée avec le rôle de connexion du serveur, le
//    temps de l'appel, puis le rôle de la requête est rétabli ;
//  · l'adresse du visiteur vient d'un en-tête que le proxy RÉÉCRIT
//    (Cloudflare devant Render), jamais du premier maillon de
//    X-Forwarded-For, que le visiteur fixe librement (contournement
//    constaté en production : tentatives de connexion illimitées).
// =====================================================================
import type { PoolClient } from "pg";
import { avecDroitsServeur } from "@/lib/server/db";

/** Consomme une unité du quota (route, empreinte) ; false = limite atteinte. */
export async function consommerQuota(
  c: PoolClient,
  route: string,
  empreinte: string,
  max: number,
  minutes: number,
): Promise<boolean> {
  return avecDroitsServeur(c, async () => {
    const r = await c.query<{ consommer_quota: boolean }>(
      `SELECT consommer_quota($1, $2, $3, $4) AS consommer_quota`,
      [route, empreinte, max, minutes],
    );
    return r.rows[0].consommer_quota;
  });
}

/** Adresse IPv4/IPv6 plausible (garde-fou : rien d'autre n'entre dans les quotas). */
function adresseValide(v: string | null): v is string {
  return !!v && v.length <= 45 && /^[0-9a-fA-F:.]+$/.test(v);
}

/**
 * Empreinte d'IP du visiteur, par ordre de confiance :
 *  1. CF-Connecting-IP / True-Client-IP : posés par Cloudflare, qui écrase
 *     toute valeur envoyée par le visiteur (vérifié sur Render le 16/12/2026) ;
 *  2. dernier maillon de X-Forwarded-For : ajouté par le proxy le plus proche ;
 *  3. « inconnu » (poste local, tests).
 */
export function empreinteIp(requete: Request): string {
  const h = requete.headers;
  for (const nom of ["cf-connecting-ip", "true-client-ip"]) {
    const v = h.get(nom)?.trim() ?? null;
    if (adresseValide(v)) return v;
  }
  const maillons = (h.get("x-forwarded-for") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  const dernier = maillons[maillons.length - 1] ?? null;
  if (adresseValide(dernier)) return dernier;
  return "inconnu";
}
