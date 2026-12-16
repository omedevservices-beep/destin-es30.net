"use client";

// =====================================================================
// Compteur de lecture (invisible). Envoie UNE vue par article et par
// session d'onglet, seulement après 5 secondes passées page visible :
// un onglet ouvert en arrière-plan puis refermé ne compte pas.
// Le jeton signé vient du serveur avec la page (voir lib/server/vues.ts).
// =====================================================================
import { useEffect } from "react";

const DELAI_MS = 5_500; // légèrement au-dessus du minimum serveur (5 s)

export default function CompteurVue({ slug, jeton, t }: { slug: string; jeton: string; t: number }) {
  useEffect(() => {
    const cle = `vue:${slug}`;
    try {
      if (sessionStorage.getItem(cle)) return; // déjà comptée dans cet onglet
    } catch { /* stockage indisponible (navigation privée stricte) : on continue */ }

    let visibleDepuis: number | null = document.visibilityState === "visible" ? Date.now() : null;
    let cumul = 0; // temps passé page visible
    let minuterie: ReturnType<typeof setTimeout> | null = null;
    let envoyee = false;

    const envoyer = () => {
      if (envoyee) return;
      envoyee = true;
      try { sessionStorage.setItem(cle, "1"); } catch { /* sans effet */ }
      void fetch(`/api/articles/${encodeURIComponent(slug)}/vue`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jeton, t }),
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => { /* une vue perdue n'affecte pas la lecture */ });
    };

    // Programme l'envoi pour le temps de lecture restant
    const armer = () => {
      if (minuterie) clearTimeout(minuterie);
      minuterie = setTimeout(envoyer, Math.max(0, DELAI_MS - cumul));
    };

    const auChangement = () => {
      if (document.visibilityState === "visible") {
        visibleDepuis = Date.now();
        armer();
      } else {
        if (visibleDepuis !== null) cumul += Date.now() - visibleDepuis;
        visibleDepuis = null;
        if (minuterie) clearTimeout(minuterie);
      }
    };

    if (visibleDepuis !== null) armer();
    document.addEventListener("visibilitychange", auChangement);
    return () => {
      document.removeEventListener("visibilitychange", auChangement);
      if (minuterie) clearTimeout(minuterie);
    };
  }, [slug, jeton, t]);

  return null;
}
