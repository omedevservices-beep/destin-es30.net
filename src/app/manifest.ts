// =====================================================================
// Manifeste PWA — /manifest.webmanifest (installabilité + thème).
// =====================================================================
export default function manifest() {
  return {
    name: "DESTINÉES30.NET — Presse écrite en ligne",
    short_name: "DESTINÉES30",
    description:
      "Média d'informations générales en ligne — Bandundu, province du Kwilu, RDC.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#011854",
    lang: "fr",
    icons: [
      { src: "/icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" },
    ],
  };
}
