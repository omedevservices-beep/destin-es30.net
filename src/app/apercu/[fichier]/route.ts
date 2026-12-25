// =====================================================================
// GET /apercu/<slug>.jpg — image d'aperçu de partage d'un article publié.
//
// Adresse publique, sans authentification, en dehors de /api/ (que le
// robots.txt interdit aux robots) : c'est elle que donnent og:image et
// twitter:image. Le paramètre ?v= (empreinte de la photo) change quand la
// rédaction change la photo à la une, ce qui force WhatsApp et Facebook à
// relire l'image au lieu de garder l'ancienne en cache.
// =====================================================================
import { articleParSlug } from "@/lib/server/contenu";
import { apercuEnCache, photoTraitable } from "@/lib/server/apercu-partage";

export const runtime = "nodejs";

const reSlug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** Bannière officielle du site, pour les articles sans photo. */
const BANNIERE = "/Assets/hero/nouveau/Bannière promotionnelle Destinées30.net.png";

export async function GET(requete: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const { fichier } = await params;
  const slug = fichier.endsWith(".jpg") ? fichier.slice(0, -4) : "";
  if (!slug || slug.length > 200 || !reSlug.test(slug)) return new Response("Introuvable", { status: 404 });

  const article = await articleParSlug(slug);
  // Seuls les articles publiés ont un aperçu (jamais un brouillon)
  if (!article || article.statut !== "publie") return new Response("Introuvable", { status: 404 });
  // Article sans photo : bannière du site (seul cas où une image générique est utilisée)
  const photo = article.image || BANNIERE;

  // Photo hébergée ailleurs : on renvoie vers elle (le serveur ne télécharge pas d'adresse tierce)
  if (!photoTraitable(photo)) return Response.redirect(photo, 302);

  try {
    const jpeg = await apercuEnCache(photo);
    return new Response(new Uint8Array(jpeg), {
      headers: {
        "content-type": "image/jpeg",
        "content-length": String(jpeg.length),
        // Un jour dans les navigateurs, une semaine dans les caches partagés ;
        // l'adresse change (?v=) quand la photo change.
        "cache-control": "public, max-age=86400, s-maxage=604800",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    // Photo source illisible : le partage garde au moins la photo d'origine
    const origine = photo.startsWith("/") ? new URL(photo, requete.url).toString() : photo;
    return Response.redirect(origine, 302);
  }
}
