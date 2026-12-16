import type { NextConfig } from "next";

/**
 * En-têtes de sécurité envoyés avec chaque page (audit du 16/12/2026) :
 *  - HSTS : le navigateur n'utilise plus jamais HTTP pour ce site ;
 *  - frame-ancestors / X-Frame-Options : interdit d'afficher le site dans
 *    la page d'un autre (« clickjacking », faux portail de connexion) ;
 *  - base-uri, object-src, form-action : ferment des voies classiques
 *    d'injection et de détournement de formulaire ;
 *  - nosniff, Referrer-Policy, Permissions-Policy : durcissement courant.
 * La CSP complète des PAGES (scripts autorisés par nonce) est posée par
 * src/proxy.ts, qui tire un nonce par page ; ici ne reste qu'une CSP
 * minimale pour les réponses d'API (JSON) — jamais deux CSP sur une page.
 */
const ENTETES_SECURITE = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
];

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false, // ne révèle plus la technologie utilisée
  images: { unoptimized: true },
  async headers() {
    return [
      { source: "/:path*", headers: ENTETES_SECURITE },
      // API : aucune ressource active attendue dans une réponse JSON
      { source: "/api/:path*", headers: [{ key: "Content-Security-Policy", value: "default-src 'none'; frame-ancestors 'none'" }] },
    ];
  },
};

export default nextConfig;
