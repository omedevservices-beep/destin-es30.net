// =====================================================================
// /rss.xml — flux RSS généré depuis la base (20 derniers articles
// publiés), cache navigateur15 min.
// =====================================================================
import { anon } from "@/lib/server/db";

export const runtime = "nodejs";

function echapper(t: string): string {
  return t
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export async function GET(): Promise<Response> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  try {
    const articles = await anon((c) =>
      c.query<{ titre: string; slug: string; chapo: string | null; publie_le: Date; rubrique: string | null }>(
        `SELECT a.titre, a.slug, a.chapo, a.publie_le, r.nom AS rubrique
           FROM articles a
           LEFT JOIN rubriques r ON r.id = a.rubrique_id
          WHERE a.statut = 'publie'
          ORDER BY a.publie_le DESC NULLS LAST
          LIMIT 20`,
      ),
    );

    const items = articles.rows
      .map((a) => {
        const lien = `${site}/article/${a.slug}`;
        const description = a.chapo ?? "";
        const categories = a.rubrique ? `<category>${echapper(a.rubrique)}</category>` : "";
        return `    <item>
      <title>${echapper(a.titre)}</title>
      <link>${echapper(lien)}</link>
      <guid isPermaLink="true">${echapper(lien)}</guid>
      <description>${echapper(description)}</description>
      <pubDate>${new Date(a.publie_le).toUTCString()}</pubDate>
${categories}
    </item>`;
      })
      .join("\n");

    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>DESTINÉES30.NET</title>
    <link>${echapper(site)}</link>
    <description>Le quotidien numérique — actualités, politique, société</description>
    <language>fr</language>
${items}
  </channel>
</rss>
`;
    return new Response(xml, {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "public, max-age=900",
      },
    });
  } catch {
    // Base injoignable (build sans .env, redémarrage) : flux VALIDE mais
    // vide — aucun item inventé ; la prochaine requête avec base le remplit.
    const vide = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <title>DESTINÉES30.NET</title>
    <link>${site}</link>
    <description>Le quotidien numérique — actualités, politique, société</description>
    <language>fr</language>
  </channel>
</rss>
`;
    return new Response(vide, {
      headers: {
        "content-type": "application/rss+xml; charset=utf-8",
        "cache-control": "public, max-age=900",
      },
    });
  }
}
