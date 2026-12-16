// =====================================================================
// Proxy Next.js — politique de sécurité du contenu (CSP) avec nonce.
//
// À chaque page servie, un nonce aléatoire est tiré : seuls les scripts
// portant ce nonce (ceux de Next.js et l'enregistrement du service
// worker) peuvent s'exécuter. Un script injecté par un pirate (faille
// XSS, extension compromise, contenu piégé) n'a pas le nonce : le
// navigateur le bloque. 'strict-dynamic' laisse les scripts autorisés
// charger leurs propres morceaux (code découpé de Next).
//
// Contreparties vérifiées (16/12/2026) : toutes les pages sont rendues à
// la demande (les données restent en cache 60 s côté serveur) ; styles
// en ligne autorisés (attributs style des animations) ; images https
// autorisées (photos d'articles hébergées sur Supabase ou ailleurs).
// =====================================================================
import { NextResponse, type NextRequest } from "next/server";

/** Construit la politique pour un nonce donné. */
export function politiqueCsp(nonce: string, dev = process.env.NODE_ENV === "development"): string {
  return [
    "default-src 'self'",
    // 'unsafe-eval' uniquement en développement (outils de débogage React)
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https:",
    "font-src 'self'",
    "connect-src 'self'",
    "media-src 'self' https:",
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "upgrade-insecure-requests",
  ].join("; ");
}

export function proxy(requete: NextRequest) {
  // 128 bits d'aléa, encodés en base64 (format attendu par la CSP)
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const csp = politiqueCsp(nonce);

  // Next lit le nonce dans l'en-tête CSP de la requête et l'appose à ses scripts
  const entetes = new Headers(requete.headers);
  entetes.set("x-nonce", nonce);
  entetes.set("Content-Security-Policy", csp);

  const reponse = NextResponse.next({ request: { headers: entetes } });
  reponse.headers.set("Content-Security-Policy", csp);
  return reponse;
}

export const config = {
  matcher: [
    {
      // Pages seulement : ni API, ni fichiers statiques (images, js, css, sw.js…)
      source: "/((?!api|_next/static|_next/image|Assets|.*\\.[a-zA-Z0-9]+$).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
