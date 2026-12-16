"use client";

import { useEffect, useState } from "react";
import { useToast } from "./Toast";

/** Bloc « Partager cet article » — copie du lien + réseaux sociaux.
 *  Couleurs de fond choisies pour un contraste ≥ 4,5:1 avec le texte blanc (WCAG AA). */
export default function ShareButtons({ titre }: { titre: string }) {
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
    { label: "X (Twitter)", cls: "btn-x", href: `https://twitter.com/intent/tweet?url=${u}&text=${t}` },
    { label: "LinkedIn", cls: "btn-li", href: `https://www.linkedin.com/sharing/share-offsite/?url=${u}` },
    { label: "WhatsApp", cls: "btn-wa", href: `https://api.whatsapp.com/send?text=${t}%20${u}` },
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

  return (
    <div className="mt-10">
      <h2 className="text-[22px] font-bold text-ink mb-4">Partager cet article :</h2>
      {/* Boutons « pilule » comme le modèle ; larges zones tactiles sur mobile */}
      <div className="flex flex-wrap gap-2.5">
        <button type="button" onClick={copy} aria-live="polite" className="pilule pilule-contour bg-white text-muted hover:bg-soft">
          {copied ? "✓ Copié" : "Copier le lien"}
        </button>
        {links.map((l) => (
          <a
            key={l.label}
            href={l.href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={`Partager sur ${l.label} (nouvel onglet)`}
            className={`pilule text-white ${l.cls}`}
          >
            {l.label}
          </a>
        ))}
      </div>
    </div>
  );
}
