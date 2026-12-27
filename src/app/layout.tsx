import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Archivo_Black, Poppins, Tinos } from "next/font/google";
import "./globals.css";
import Header from "@/components/Header";
import Footer from "@/components/Footer";
import BackToTop from "@/components/BackToTop";
import ToastProvider from "@/components/Toast";
import PushBanner from "@/components/PushBanner";
import { rubriques } from "@/lib/server/contenu";
import PublicSiteChrome from "@/components/PublicSiteChrome";

// Polices auto-hébergées par next/font : téléchargées à la compilation puis servies
// depuis le site lui-même (aucune requête vers Google chez le lecteur, pas de
// décalage de mise en page). Exposées en variables CSS pour Tailwind et globals.css.
const poppins = Poppins({
  subsets: ["latin"],
  weight: ["300", "400", "500", "600", "700", "800"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-sans",
});
const archivoBlack = Archivo_Black({
  subsets: ["latin"],
  weight: "400",
  display: "swap",
  variable: "--font-display",
});

// Police « journal » à empattements (équivalent libre du Times) pour le corps
// des articles : lecture longue confortable, comme la presse écrite.
const tinos = Tinos({
  subsets: ["latin"],
  weight: ["400", "700"],
  style: ["normal", "italic"],
  display: "swap",
  variable: "--font-serif",
});

// Adresse publique du site : base des URL absolues (Open Graph, canoniques).
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";

// Couleur de la barre du navigateur mobile = marine de la palette.
export const viewport: Viewport = { themeColor: "#011854" };

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  manifest: "/manifest.webmanifest",
  title: {
    default: "DESTINÉES30.NET — Presse écrite en ligne",
    template: "%s | DESTINÉES30.NET",
  },
  description:
    "DESTINÉES30.NET — média d'informations générales en ligne, presse écrite numérique. Bandundu, province du Kwilu, République démocratique du Congo.",
  keywords: ["RDC", "Congo", "actualité", "politique", "économie", "Kwilu", "Bandundu", "presse en ligne"],
  openGraph: {
    type: "website",
    siteName: "DESTINÉES30.NET",
    locale: "fr_FR",
    // Accueil et pages sans image propre : bannière du média
    images: [{ url: "/Assets/partage-accueil.jpg", width: 1200, height: 630, type: "image/jpeg", alt: "DESTINÉES30.NET — Presse écrite en ligne" }],
  },
  twitter: { card: "summary_large_image" },
};

const ENREGISTREMENT_SW = `if("serviceWorker" in navigator){window.addEventListener("load",function(){navigator.serviceWorker.register("/sw.js").catch(function(){})});navigator.serviceWorker.addEventListener("message",function(e){if(e.data&&e.data.type==="ouvrir-article"&&e.data.url){window.location.assign(e.data.url)}})}`;
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Repli gracieux : sans base joignable (build sans .env, démarrage avant
  // migrations), le chrome public reste servi avec listes vides — les pages
  // qui ont besoin de données affichent leur propre état.
  const listeRubriques = await rubriques().catch(() => []);
  // Nonce CSP tiré par src/proxy.ts pour cette page : sans lui, le
  // navigateur refuserait d'exécuter le script en ligne ci-dessous.
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // data-scroll-behavior : Next désactive le défilement doux pendant les changements de page
    <html lang="fr" data-scroll-behavior="smooth" className={`${poppins.variable} ${archivoBlack.variable} ${tinos.variable}`}>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: ENREGISTREMENT_SW }} />
        {/* Sans JavaScript (bloqué, lent ou en échec), les blocs « Reveal » resteraient
            à opacité 0 : on les affiche directement, pour que le texte des articles
            soit toujours lisible. Le style en ligne est permis par la CSP (style-src). */}
        <noscript>
          <style>{".reveal{opacity:1!important;transform:none!important}"}</style>
        </noscript>
      </head>
      <body>
        {/* Lien d'évitement : permet au clavier de sauter la navigation (WCAG 2.4.1) */}
        <a
          href="#contenu"
          className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-[2000] focus:bg-marine focus:text-white focus:px-4 focus:py-2 focus:rounded"
        >
          Aller au contenu
        </a>
        <ToastProvider>
          <PublicSiteChrome>
            <Header rubriques={listeRubriques} />
          </PublicSiteChrome>
          <main id="contenu" tabIndex={-1} className="outline-none">
            {children}
          </main>
          <PublicSiteChrome>
            <Footer rubriques={listeRubriques} />
            <PushBanner />
            <BackToTop />
          </PublicSiteChrome>
        </ToastProvider>
      </body>
    </html>
  );
}
