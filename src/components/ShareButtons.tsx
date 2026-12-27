"use client";

import { useEffect, useRef, useState } from "react";
import { useToast } from "./Toast";

/** Compte X de la rédaction (sans @), crédité dans chaque partage sur X. */
const COMPTE_X_REDACTION = "MakwalaMul36005";

/** Phoenix : la rédaction s'y connecte pour promouvoir et « booster » les articles.
 *  Phoenix n'offre pas d'adresse de partage directe : le bouton ouvre la page de
 *  connexion dans un nouvel onglet ET copie le lien de l'article, prêt à coller. */
const PHOENIX_CONNEXION = "https://phoenix-browser.com/account/login";

/** Nom du fichier image transmis à l'application choisie ou téléchargé. */
const NOM_VISUEL = "destinees30-article.jpg";

/** Bloc « Partager cet article » — copie du lien + réseaux sociaux.
 *  Couleurs de fond choisies pour un contraste ≥ 4,5:1 avec le texte blanc (WCAG AA). */
export default function ShareButtons({ titre, visuel }: { titre: string; visuel: string }) {
  const [url, setUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setUrl(window.location.href);
  }, []);

  const t = encodeURIComponent(titre);
  const u = encodeURIComponent(url);
  const links = [
    { label: "Facebook", cls: "btn-fb", href: `https://www.facebook.com/sharer/sharer.php?u=${u}` },
    // X : texte (titre) et lien de l'article préremplis, publication créditée au
    // compte de la rédaction (« via @MakwalaMul36005 »).
    { label: "X (Twitter)", cls: "btn-x", href: `https://x.com/intent/post?url=${u}&text=${t}&via=${COMPTE_X_REDACTION}` },
    { label: "LinkedIn", cls: "btn-li", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: "WhatsApp", cls: "btn-wa", href: `https://api.whatsapp.com/send?text=${u}` },
    { label: "E-mail", cls: "btn-mail", href: `mailto:?subject=${t}&body=${u}` },
  ];

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      toast.show("Lien copié dans le presse-papiers");
      setTimeout(() => setCopied(false), 2200);
    } catch {
      toast.show("Copie impossible — sélectionnez manuellement l'URL");
    }
  };

  // Visuel vertical : envoyé comme une vraie image, avec le lien seul en
  // légende (le titre est déjà écrit sur l'image). L'application l'affiche donc en grand, contrairement à l'aperçu
  // d'un lien, dont elle choisit elle-même la taille. Sans partage de fichiers
  // (la plupart des ordinateurs), l'image est téléchargée.
  const fichier = useRef<File | null>(null);
  const [preparation, setPreparation] = useState(false);
  const partagerVisuel = async () => {
    if (preparation) return;
    setPreparation(true);
    try {
      if (!fichier.current) {
        const reponse = await fetch(visuel);
        if (!reponse.ok) throw new Error("visuel indisponible");
        fichier.current = new File([await reponse.blob()], NOM_VISUEL, { type: "image/jpeg" });
      }
      const donnees = { files: [fichier.current], text: url };
      if (navigator.canShare?.(donnees)) {
        await navigator.share(donnees);
      } else {
        const adresse = URL.createObjectURL(fichier.current);
        const lien = document.createElement("a");
        lien.href = adresse;
        lien.download = NOM_VISUEL;
        lien.click();
        setTimeout(() => URL.revokeObjectURL(adresse), 10_000);
        toast.show("Visuel téléchargé : joignez-le à votre publication");
      }
    } catch (erreur) {
      const nom = erreur instanceof Error ? erreur.name : "";
      if (nom === "AbortError") return; // partage annulé par le lecteur
      // Image arrivée trop tard : le navigateur exige un nouveau geste
      toast.show(nom === "NotAllowedError" ? "Visuel prêt : touchez à nouveau le bouton" : "Visuel indisponible — réessayez ou copiez le lien");
    } finally {
      setPreparation(false);
    }
  };

  // WhatsApp sur téléphone : le visuel part en grande image avec le lien (l'aperçu
  // d'un simple lien y est bien plus petit). Ailleurs, le bouton ouvre WhatsApp.
  const versWhatsApp = (e: React.MouseEvent) => {
    const essai = { files: [new File([""], NOM_VISUEL, { type: "image/jpeg" })] };
    if (!window.matchMedia("(pointer: coarse)").matches || !navigator.canShare?.(essai)) return;
    e.preventDefault();
    void partagerVisuel();
  };

  // Phoenix : copie le lien de l'article (sans bloquer l'ouverture de l'onglet,
  // assurée par le lien lui-même) puis prévient la rédaction qu'il est prêt.
  const versPhoenix = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.show("Lien de l'article copié : collez-le dans Phoenix pour le promouvoir");
    } catch {
      toast.show("Phoenix s'ouvre : copiez le lien de l'article avec « Copier le lien »");
    }
  };

  return (
    <div className="mt-10">
      <h2 className="text-[22px] font-bold text-ink mb-4">Partager cet article :</h2>
      {/* Boutons « pilule » comme le modèle ; larges zones tactiles sur mobile */}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" onClick={partagerVisuel} aria-busy={preparation} className="pilule text-white bg-marine hover:bg-marine-hover">
          {preparation ? "Préparation…" : "Partager le visuel"}
        </button>
        <button type="button" onClick={copy} aria-live="polite" className="pilule pilule-contour bg-white text-muted hover:bg-soft">
          {copied ? "✓ Copié" : "Copier le lien"}
        </button>
        {links.map((l) => (
          <a
            key={l.label}
            href={l.href}
            onClick={l.cls === "btn-wa" ? versWhatsApp : undefined}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Partager sur ${l.label} (nouvel onglet)`}
            className={`pilule text-white ${l.cls} ${l.cls === "btn-x" ? "gap-1.5" : ""}`}
          >
            {/* Logo X (marque officielle, tracé simplifié) devant le libellé */}
            {l.cls === "btn-x" && (
              <svg viewBox="0 0 24 24" fill="currentColor" className="w-[14px] h-[14px] shrink-0" aria-hidden="true">
                <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
              </svg>
            )}
            {l.label}
          </a>
        ))}
        {/* Phoenix : même pilule que les autres plateformes, avec son logo (flamme) */}
        <a
          href={PHOENIX_CONNEXION}
          target="_blank"
          rel="noopener noreferrer"
          onClick={versPhoenix}
          aria-label="Promouvoir sur Phoenix (nouvel onglet, le lien de l'article est copié)"
          className="pilule text-white btn-phoenix gap-1.5"
        >
          <svg viewBox="0 0 24 24" fill="currentColor" className="w-[15px] h-[15px] shrink-0" aria-hidden="true">
            <path d="M12 2c1 3.2-.6 5-2 6.6C8.6 10.2 7 12 7 14.6A5 5 0 0 0 12 20a5 5 0 0 0 5-5.2c0-2-1-3.6-2.2-4.8.2 1.6-.4 2.8-1.4 3.3.4-2.9-.6-6.6-1.4-11.3zM12 22a7 7 0 0 1-7-7.2C5 9.4 11 7 12 2c3 3 7 7.3 7 12.8A7 7 0 0 1 12 22z" />
          </svg>
          Phoenix
        </a>
      </div>
    </div>
  );
}
