"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import SafeImage from "./SafeImage";

export type Diapos = { src?: string; alt: string; slug: string; ajustement?: "couvrir" | "contenir" }[];

/** Slider « bande passante » : fondu automatique + flèches + points.
 *  Diapos = derniers articles publiés (props, base de données). */
export default function HeroSlider({ slides }: { slides: Diapos }) {
  const [idx, setIdx] = useState(0);
  // Défilement suspendu au survol ou au focus clavier (WCAG 2.2.2 « Pause, arrêt, masquage »)
  const [enPause, setEnPause] = useState(false);
  const n = slides.length || 1;
  // Images déjà demandées : on ne charge que la diapo visible et la suivante
  // (avant : les 8 images, ~2,8 Mo, partaient dès l'ouverture de chaque page).
  const [chargees, setChargees] = useState<Set<number>>(() => new Set([0, 1 % n]));
  useEffect(() => {
    setChargees((prec) => (prec.has(idx) && prec.has((idx + 1) % n) ? prec : new Set([...prec, idx, (idx + 1) % n])));
  }, [idx, n]);

  useEffect(() => {
    // Pas de défilement automatique si le lecteur a demandé moins d'animations
    const reduit = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (enPause || reduit || n < 2) return;
    const t = setInterval(() => setIdx((i) => (i + 1) % n), 5000);
    return () => clearInterval(t);
  }, [n, enPause]);

  return (
    <div
      className="hero-wrap"
      onMouseEnter={() => setEnPause(true)}
      onMouseLeave={() => setEnPause(false)}
      onFocus={() => setEnPause(true)}
      onBlur={() => setEnPause(false)}
    >
    <div className="slider" role="region" aria-roledescription="carrousel" aria-label="Images à la une">
      {(slides.length ? slides : [{ alt: "DESTINÉES30.NET", slug: "" }]).map((img, i) => {
        // Diapo pas encore atteinte : fond de la palette, sans téléchargement
        const inner = chargees.has(i) ? (
          <SafeImage
            src={img.src}
            alt={img.alt}
            fallbackLabel={img.alt}
            prioritaire={i === 0}
            sizes="(max-width: 1023px) 100vw, 66vw"
            adapter={false} /* bannières au format du cadre : cadrage validé, inchangé */
            // « contenir » : image d'un autre format montrée entière, jamais coupée ni étirée
            className={img.ajustement === "contenir" ? "hero-contenir" : ""}
          />
        ) : null;
        return (
          <div key={i} className={`slide ${i === idx ? "active" : ""}`}>
            {img.slug ? (
              <Link href={`/article/${img.slug}`} aria-label={img.alt}>
                {inner}
              </Link>
            ) : (
              inner
            )}
          </div>
        );
      })}
      <button className="arrow prev" onClick={() => setIdx((idx - 1 + n) % n)} aria-label="Image précédente">
        ‹
      </button>
      <button className="arrow next" onClick={() => setIdx((idx + 1) % n)} aria-label="Image suivante">
        ›
      </button>
    </div>
      {/* Indicateurs : un point par diapositive réellement présente, le point actif
          en rouge suit le défilement automatique, les flèches et les clics. */}
      <div className="dots" role="group" aria-label="Choisir une image du carrousel">
        {(slides.length ? slides : [{ alt: "", slug: "" }]).map((_, i) => (
          <button
            key={i}
            type="button"
            className={i === idx ? "active" : ""}
            onClick={() => setIdx(i)}
            aria-label={`Image ${i + 1} sur ${n}`}
            aria-current={i === idx ? "true" : undefined}
          />
        ))}
      </div>
    </div>
  );
}
