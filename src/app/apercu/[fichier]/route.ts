// =====================================================================
// GET /apercu/<slug>.jpg — image d'aperçu de partage d'un article publié.
//
// Adresse publique, sans authentification, en dehors de /api/ (que le
// robots.txt interdit aux robots) : c'est elle que donnent og:image et
// twitter:image. Le paramètre ?v= (empreinte de la photo) change quand la
// rédaction change la photo à la une, ce qui force WhatsApp et Facebook à
// relire l'image au lieu de garder l'ancienne en cache.
//
// GET /apercu/<slug>.vertical.jpg — carte verticale 1200 × 1500 (photo et
// texte) ; GET /apercu/<slug>.photo.jpg — photo seule 4:3 (aperçu WhatsApp) :
// voir src/lib/server/carte-partage.tsx. Un slug ne contient jamais
// de point : les adresses ne peuvent pas se confondre.
// =====================================================================
import { articleParSlug } from "@/lib/server/contenu";
import { photoTraitable, slugApercuValide } from "@/lib/server/apercu-partage";
import { carteEnCache, horizontaleEnCache, photoEnCache } from "@/lib/server/carte-partage";

export const runtime = "nodejs";

/** Bannière officielle du site, pour les articles sans photo. */
const BANNIERE = "/Assets/hero/nouveau/Bannière promotionnelle Destinées30.net.png";

/** Un jour dans les navigateurs, une semaine dans les caches partagés ;
 *  l'adresse change (?v=) quand l'image change. */
const CACHE_LONG = "public, max-age=86400, s-maxage=604800";

const reponseJpeg = (jpeg: Buffer, cache: string) =>
  new Response(new Uint8Array(jpeg), {
    headers: {
      "content-type": "image/jpeg",
      "content-length": String(jpeg.length),
      "cache-control": cache,
      "x-content-type-options": "nosniff",
    },
  });

export async function GET(requete: Request, { params }: { params: Promise<{ fichier: string }> }) {
  const { fichier } = await params;
  const vertical = fichier.endsWith(".vertical.jpg");
  const photo43 = fichier.endsWith(".photo.jpg");
  const slug = fichier.endsWith(".jpg") ? fichier.slice(0, vertical ? -13 : photo43 ? -10 : -4) : "";
  if (!slugApercuValide(slug)) return new Response("Introuvable", { status: 404 });

  const article = await articleParSlug(slug);
  // Seuls les articles publiés ont un aperçu (jamais un brouillon)
  if (!article || article.statut !== "publie") return new Response("Introuvable", { status: 404 });

  if (vertical) {
    const { jpeg, complete } = await carteEnCache(slug, article);
    // Photo momentanément illisible : carte de secours, gardée peu de temps
    return reponseJpeg(jpeg, complete ? CACHE_LONG : "public, max-age=60");
  }

  // Article sans photo : bannière du site (seul cas où une image générique est utilisée)
  const photo = article.image || BANNIERE;

  // Photo hébergée ailleurs : on renvoie vers elle (le serveur ne télécharge pas d'adresse tierce)
  if (!photoTraitable(photo)) return Response.redirect(photo, 302);

  try {
    const jpeg = await (photo43 && article.image ? photoEnCache(slug, photo) : horizontaleEnCache(slug, photo));
    return reponseJpeg(jpeg, CACHE_LONG);
  } catch {
    // Photo source illisible : le partage garde au moins la photo d'origine
    const origine = photo.startsWith("/") ? new URL(photo, requete.url).toString() : photo;
    return Response.redirect(origine, 302);
  }
}
