// =====================================================================
// /sitemap.xml — plan du site généré DEPUIS LA BASE (rubriques +
// articles publiés + pages statiques), revalidé toutes les15 min.
// (Convention metadata Next — remplace le fichier statique livré.)
// =====================================================================
import type { MetadataRoute } from "next";
import { anon } from "@/lib/server/db";

export const revalidate = 900;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "https://destinees30.net";
  const maintenant = new Date();

  const statiques = [
    "",
    "a-propos",
    "charte",
    "mentions-legales",
    "contact",
    "droit-de-reponse",
    "recherche",
  ].map((p) => ({
    url: `${site}/${p}`,
    lastModified: maintenant,
    changeFrequency: "weekly" as const,
    priority: p ? 0.6 : 1,
  }));

  // Repli : build sans base joignable → pages statiques seules (aucune URL
  // fictive ; les pages réelles reviennent dès que la base répond).
  const [rubriques, articles] = await Promise.all([
    anon((c) =>
      c.query<{ slug: string }>(`SELECT slug FROM rubriques WHERE actif ORDER BY ordre, nom`),
    ).catch(() => ({ rows: [] as { slug: string }[] })),
    anon((c) =>
      c.query<{ slug: string; publie_le: Date | null; modifie_le: Date }>(
        `SELECT slug, publie_le, modifie_le FROM articles
          WHERE statut = 'publie' ORDER BY publie_le DESC NULLS LAST`,
      ),
    ).catch(() => ({ rows: [] as { slug: string; publie_le: Date | null; modifie_le: Date }[] })),
  ]);

  return [
    ...statiques,
    ...rubriques.rows.map((r) => ({
      url: `${site}/rubrique/${r.slug}`,
      lastModified: maintenant,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
    ...articles.rows.map((a) => ({
      url: `${site}/article/${a.slug}`,
      lastModified: a.publie_le ?? a.modifie_le,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    })),
  ];
}
