"use client";
// =====================================================================
// Cloche de notifications de l'administration (commentaires).
//
//  · interroge /api/comments/notifications toutes les 30 s quand l'onglet
//    est affiché (toutes les 2 min en arrière-plan), et aussitôt quand
//    on revient sur l'onglet ou après une action de modération ;
//  · pastille : nombre de commentaires à traiter (en attente + signalés),
//    point rouge si un commentaire est arrivé depuis la dernière
//    ouverture du panneau (mémorisé sur cet appareil, par compte) ;
//  · à l'arrivée d'un nouveau commentaire : message à l'écran, annonce
//    pour les lecteurs d'écran et, si la personne l'a autorisé, alerte
//    du navigateur quand l'onglet est en arrière-plan ;
//  · panneau : derniers commentaires en attente (auteur, extrait,
//    article, ancienneté) avec accès direct à la gestion ;
//  · le titre de l'onglet affiche le nombre en attente : « (3) … ».
// Communique avec la page de gestion par deux événements du navigateur :
//   « d30:commentaires-maj »     (la page a changé quelque chose → relire)
//   « d30:nouveau-commentaire »  (la cloche a vu arriver un commentaire)
// =====================================================================
import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { appelAPI } from "@/lib/client-api";
import { useToast } from "@/components/Toast";

type Notification = {
  id: string;
  extrait: string;
  tronque: boolean;
  cree_le: string;
  visiteur: boolean;
  auteur: string;
  article_slug: string;
  article_titre: string;
};

type Reponse = {
  en_attente: number;
  signales: number;
  dernier_le: string | null;
  derniers: Notification[];
  serveur_le: string;
};

const INTERVALLE_VISIBLE_MS = 30_000;
const INTERVALLE_ARRIERE_PLAN_MS = 120_000;

/** Ancienneté lisible : « à l'instant », « il y a 5 min », « il y a 2 h », « le 14/12 ». */
function anciennete(iso: string, maintenant: number): string {
  const s = Math.max(0, Math.round((maintenant - new Date(iso).getTime()) / 1000));
  if (s < 60) return "à l'instant";
  if (s < 3600) return `il y a ${Math.floor(s / 60)} min`;
  if (s < 86_400) return `il y a ${Math.floor(s / 3600)} h`;
  return "le " + new Date(iso).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
}

export default function ClocheCommentaires({
  utilisateurId,
  surCompte,
}: {
  utilisateurId: string;
  /** Prévient la mise en page du nombre à traiter (badge du menu). */
  surCompte?: (n: number) => void;
}) {
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [ouvert, setOuvert] = useState(false);
  const [vuLe, setVuLe] = useState<string | null>(null);
  const [annonce, setAnnonce] = useState("");
  const [permission, setPermission] = useState<NotificationPermission | "indisponible">("indisponible");
  const dernierConnu = useRef<string | null>(null);
  const panneau = useRef<HTMLDivElement>(null);
  const bouton = useRef<HTMLButtonElement>(null);
  const toast = useToast();
  const cleVu = `d30:notif-commentaires-vu:${utilisateurId}`;

  // Mémoire locale de la dernière consultation + état des alertes navigateur
  useEffect(() => {
    setVuLe(localStorage.getItem(cleVu));
    if (typeof window !== "undefined" && "Notification" in window) setPermission(Notification.permission);
  }, [cleVu]);

  const charger = useCallback(async () => {
    const r = await appelAPI<Reponse>("/api/comments/notifications", {}, false);
    if (!r.ok) return; // rôle sans accès ou réseau coupé : la cloche reste muette
    const d = r.corps;
    const precedent = dernierConnu.current;
    // Nouveau commentaire depuis la lecture précédente (pas au premier chargement)
    if (precedent !== null && d.dernier_le && d.dernier_le > precedent) {
      const plusRecent = d.derniers[0];
      const message = plusRecent
        ? `Nouveau commentaire de ${plusRecent.auteur} sur « ${plusRecent.article_titre} »`
        : "Nouveau commentaire à modérer";
      toast.show(message);
      setAnnonce(message);
      window.dispatchEvent(new Event("d30:nouveau-commentaire"));
      // Alerte du navigateur seulement si l'onglet est caché et que la personne l'a autorisée
      if (document.hidden && "Notification" in window && Notification.permission === "granted") {
        try {
          const n = new Notification("Destinées30 — commentaire à modérer", {
            body: plusRecent ? `${plusRecent.auteur} : ${plusRecent.extrait}` : message,
            tag: "d30-commentaires",
          });
          n.onclick = () => {
            window.focus();
            window.location.href = "/admin/commentaires";
          };
        } catch {
          /* navigateur sans prise en charge : le message à l'écran suffit */
        }
      }
    }
    dernierConnu.current = d.dernier_le ?? precedent ?? "";
    setDonnees(d);
  }, [toast]);

  // Interrogation régulière, plus espacée quand l'onglet est caché
  useEffect(() => {
    let minuteur: ReturnType<typeof setTimeout>;
    let actif = true;
    const boucle = async () => {
      await charger();
      if (!actif) return;
      minuteur = setTimeout(boucle, document.hidden ? INTERVALLE_ARRIERE_PLAN_MS : INTERVALLE_VISIBLE_MS);
    };
    void boucle();
    const auRetour = () => {
      if (!document.hidden) void charger();
    };
    const apresAction = () => void charger();
    document.addEventListener("visibilitychange", auRetour);
    window.addEventListener("d30:commentaires-maj", apresAction);
    return () => {
      actif = false;
      clearTimeout(minuteur);
      document.removeEventListener("visibilitychange", auRetour);
      window.removeEventListener("d30:commentaires-maj", apresAction);
    };
  }, [charger]);

  // Nombre en attente dans le titre de l'onglet
  const aTraiter = (donnees?.en_attente ?? 0) + (donnees?.signales ?? 0);
  useEffect(() => {
    surCompte?.(aTraiter);
  }, [aTraiter, surCompte]);
  // (réappliqué à chaque lecture : une navigation peut avoir changé le titre)
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\)\s/, "");
    document.title = donnees && donnees.en_attente > 0 ? `(${donnees.en_attente}) ${base}` : base;
  }, [donnees]);
  useEffect(
    () => () => {
      // Au démontage (déconnexion) : titre sans compteur
      document.title = document.title.replace(/^\(\d+\)\s/, "");
    },
    [],
  );

  // Fermeture par Échap ou clic à l'extérieur
  useEffect(() => {
    if (!ouvert) return;
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOuvert(false);
        bouton.current?.focus();
      }
    };
    const surClic = (e: MouseEvent) => {
      const cible = e.target as Node;
      if (!panneau.current?.contains(cible) && !bouton.current?.contains(cible)) setOuvert(false);
    };
    document.addEventListener("keydown", surTouche);
    document.addEventListener("mousedown", surClic);
    return () => {
      document.removeEventListener("keydown", surTouche);
      document.removeEventListener("mousedown", surClic);
    };
  }, [ouvert]);

  const basculer = () => {
    const suivant = !ouvert;
    setOuvert(suivant);
    // Ouvrir le panneau = notifications consultées sur cet appareil
    if (suivant && donnees?.dernier_le) {
      localStorage.setItem(cleVu, donnees.dernier_le);
      setVuLe(donnees.dernier_le);
    }
  };

  const activerAlertes = async () => {
    if (!("Notification" in window)) return;
    const choix = await Notification.requestPermission();
    setPermission(choix);
    toast.show(choix === "granted" ? "Alertes du navigateur activées" : "Alertes du navigateur non autorisées");
  };

  const nonVu = !!donnees?.dernier_le && (!vuLe || donnees.dernier_le > vuLe);
  const maintenant = donnees ? new Date(donnees.serveur_le).getTime() : 0;
  const libelle =
    aTraiter === 0
      ? "Notifications : aucun commentaire à traiter"
      : `Notifications : ${aTraiter} commentaire${aTraiter > 1 ? "s" : ""} à traiter${nonVu ? ", dont des nouveaux" : ""}`;

  return (
    <div className="relative">
      <button
        ref={bouton}
        type="button"
        onClick={basculer}
        aria-label={libelle}
        aria-expanded={ouvert}
        aria-haspopup="dialog"
        className="relative grid h-11 w-11 place-items-center rounded-xl border border-[#e6e9ed] bg-white text-[#313943] transition hover:border-brand hover:text-brand focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand"
      >
        {/* Cloche dessinée en SVG (aucune police d'icônes externe) */}
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-[21px] w-[21px]" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {aTraiter > 0 && (
          <span className="absolute -right-1.5 -top-1.5 grid h-[20px] min-w-[20px] place-items-center rounded-full bg-brand px-1 text-[11px] font-bold leading-none text-white ring-2 ring-white">
            {aTraiter > 99 ? "99+" : aTraiter}
          </span>
        )}
        {nonVu && aTraiter === 0 && <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-brand" />}
      </button>

      {/* Annonce discrète pour les lecteurs d'écran */}
      <p className="sr-only" aria-live="polite">{annonce}</p>

      {ouvert && (
        <div
          ref={panneau}
          role="dialog"
          aria-label="Commentaires à modérer"
          className="fixed left-3 right-3 top-[76px] z-50 max-h-[calc(100vh-96px)] overflow-y-auto rounded-2xl border border-[#e6e9ed] bg-white shadow-[0_18px_50px_rgba(15,23,42,.18)] sm:absolute sm:left-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[390px]"
        >
          <div className="flex items-center justify-between border-b border-[#edf0f2] px-4 py-3.5">
            <p className="text-[15px] font-bold text-[#20242a]">Commentaires à modérer</p>
            <span className="rounded-full bg-[#fff0f1] px-2.5 py-1 text-xs font-bold text-brand">{donnees?.en_attente ?? 0} en attente</span>
          </div>

          {donnees && donnees.signales > 0 && (
            <Link
              href="/admin/commentaires?onglet=signale"
              onClick={() => setOuvert(false)}
              className="flex items-center gap-2 border-b border-[#edf0f2] bg-orange-50 px-4 py-2.5 text-[13px] font-semibold text-orange-800 hover:bg-orange-100"
            >
              ⚑ {donnees.signales} commentaire{donnees.signales > 1 ? "s" : ""} signalé{donnees.signales > 1 ? "s" : ""} par des lecteurs
            </Link>
          )}

          {!donnees || donnees.derniers.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-[#78818c]">Aucun commentaire en attente. Tout est à jour.</p>
          ) : (
            <ul className="divide-y divide-[#f0f2f4]">
              {donnees.derniers.map((n) => {
                const neuf = !vuLe || n.cree_le > vuLe;
                return (
                  <li key={n.id}>
                    <Link
                      href="/admin/commentaires?onglet=en_attente"
                      onClick={() => setOuvert(false)}
                      className="block px-4 py-3 transition hover:bg-[#f7f8f9]"
                    >
                      <div className="flex items-center gap-2">
                        {neuf && <span className="h-2 w-2 shrink-0 rounded-full bg-brand" aria-label="nouveau" />}
                        <span className="truncate text-[13.5px] font-bold text-[#20242a]">{n.auteur}</span>
                        <span className="shrink-0 rounded bg-[#f2f4f6] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[#66707c]">
                          {n.visiteur ? "Visiteur" : "Compte"}
                        </span>
                        <span className="ml-auto shrink-0 text-[11.5px] text-[#8b929c]">{anciennete(n.cree_le, maintenant)}</span>
                      </div>
                      {/* Texte affiché tel quel (jamais interprété comme du HTML) */}
                      <p className="mt-1 line-clamp-2 break-words text-[13px] text-[#48515d]">
                        {n.extrait}
                        {n.tronque ? "…" : ""}
                      </p>
                      <p className="mt-1 truncate text-[11.5px] text-[#8b929c]">sur « {n.article_titre} »</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="flex flex-col gap-2 border-t border-[#edf0f2] p-3">
            <Link
              href="/admin/commentaires?onglet=en_attente"
              onClick={() => setOuvert(false)}
              className="rounded-xl bg-brand px-3 py-2.5 text-center text-sm font-bold text-white transition hover:bg-brand-dark"
            >
              Ouvrir la gestion des commentaires
            </Link>
            {permission === "default" && (
              <button type="button" onClick={() => void activerAlertes()} className="rounded-xl border border-[#e2e6ea] px-3 py-2 text-[13px] font-semibold text-[#46505b] hover:bg-[#f5f7f8]">
                Recevoir aussi une alerte du navigateur
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
