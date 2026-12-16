import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      // Palette DESTINÉES30 — extraite des visuels de public/Assets/hero (couleurs du
      // drapeau congolais). Mêmes valeurs que les variables CSS de src/app/globals.css :
      // toute modification se fait aux deux endroits. Chaque couple texte/fond utilisé
      // passe le contraste WCAG AA (≥ 4,5:1) — détail dans le rapport de livraison.
      colors: {
        brand: {
          DEFAULT: "#cb0205", // rouge des visuels : badges, boutons d'action (blanc dessus : 5,92:1)
          dark: "#a30204", // rouge foncé : survols (blanc dessus : 8,18:1)
          blue: "#0151d2", // bleu roi : liens et accents (6,75:1 sur blanc)
          gold: "#f6cb09", // jaune des visuels : filets, accents (texte marine dessus : 10,69:1)
        },
        marine: {
          DEFAULT: "#011854", // bleu nuit : navigation, pied de page (blanc dessus : 16,67:1)
          hover: "#012a7a", // marine éclairci : survols sur fond marine (blanc : 13,02:1)
          clair: "#c9d6ee", // texte secondaire sur marine (11,38:1)
        },
        ciel: "#5cb1f7", // bleu ciel : décor et texte sur marine uniquement (7,21:1)
        ink: "#1a1f2e", // encre du texte courant (16,41:1 sur blanc)
        muted: "#5b6475", // texte secondaire (5,96:1 sur blanc, 5,50:1 sur fond doux)
        line: "#dbe2ee", // filets et bordures
        soft: "#f3f6fb", // fond doux des encadrés
      },
      fontFamily: {
        // Polices auto-hébergées par next/font (variables posées dans app/layout.tsx)
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Arial", "sans-serif"],
        display: ["var(--font-display)", "'Arial Black'", "Impact", "sans-serif"],
        serif: ["var(--font-serif)", "Georgia", "'Times New Roman'", "serif"], // corps des articles
      },
      keyframes: {
        ticker: { "0%": { transform: "translateX(0)" }, "100%": { transform: "translateX(-100%)" } },
        "label-pulse": { "0%,100%": { filter: "brightness(1)" }, "50%": { filter: "brightness(1.25)" } },
        kenburns: { from: { transform: "scale(1.06)" }, to: { transform: "scale(1)" } },
        "fade-up": { from: { opacity: "0", transform: "translateY(26px)" }, to: { opacity: "1", transform: "translateY(0)" } },
      },
      animation: {
        ticker: "ticker 70s linear infinite",
        "label-pulse": "label-pulse 2.5s ease-in-out infinite",
        kenburns: "kenburns 8s ease-out forwards",
        "fade-up": "fade-up .7s ease forwards",
      },
    },
  },
  plugins: [],
};

export default config;
