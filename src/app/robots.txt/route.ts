// =====================================================================
// /robots.txt — directives + sitemap (cache navigateur15 min).
// =====================================================================

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  const site = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
  const texte = `User-agent: *
Allow: /
Disallow: /admin
Disallow: /api/

Sitemap: ${site}/sitemap.xml
`;
  return new Response(texte, {
    headers: {
      "content-type": "text/plain; charset=utf-8",
      "cache-control": "public, max-age=900",
    },
  });
}
