"use client";

import { useEffect, useRef, useState } from "react";
import { variantesImage } from "@/lib/images";

/** Image avec fondu au chargement + repli SVG hors-ligne (réseau indisponible).
 *  L'image prioritaire (la première visible) s'affiche sans fondu : avec le fondu,
 *  elle restait invisible jusqu'au chargement du JavaScript (≈ 2,5 s de plus sur 4G).
 *
 *  Cadrage adaptatif (2026-12-25) : dans un cadre « cover » (cartes, photo à la
 *  une), une photo verticale perdait la tête, les épaules ou le corps du sujet.
 *  Dès que l'image est chargée, si le remplissage du cadre couperait plus de
 *  20 % de la HAUTEUR de la photo, elle est affichée ENTIÈRE (contain), centrée
 *  sur un fond flou d'elle-même : ni coupée, ni déformée, cadre inchangé.
 *  Les photos paysage gardent le remplissage habituel. */
export default function SafeImage({
  src,
  alt,
  fallbackLabel = "DESTINÉES30.NET",
  className = "",
  prioritaire = false,
  sizes = "100vw",
  adapter = true,
}: {
  src?: string;
  alt: string;
  fallbackLabel?: string;
  className?: string;
  /** Image visible dès l'ouverture (première diapo) : chargée tout de suite, en priorité haute */
  prioritaire?: boolean;
  /** Largeur affichée de l'image (attribut sizes), pour choisir la bonne version */
  sizes?: string;
  /** Cadrage adaptatif des photos verticales (désactivable pour un cadre maîtrisé) */
  adapter?: boolean;
}) {
  const [loaded, setLoaded] = useState(false);
  // Vrai quand le remplissage du cadre couperait trop la photo (portrait)
  const [entiere, setEntiere] = useState(false);
  const [current, setCurrent] = useState(src || "");
  const imgRef = useRef<HTMLImageElement>(null);

  // L'image a pu finir de charger avant l'hydratation React : onLoad ne se
  // déclenche alors jamais et elle resterait invisible (opacité 0).
  useEffect(() => {
    const img = imgRef.current;
    if (img?.complete) {
      if (img.naturalWidth > 0) {
        setLoaded(true);
        verifierCadrage(img);
      }
      else if (current && !current.startsWith("data:")) onError();
    }
  }, [current]);

  /** Compare les proportions de la photo à celles de son cadre « cover ». */
  function verifierCadrage(img: HTMLImageElement) {
    if (!adapter || entiere || !img.naturalWidth || !img.naturalHeight) return;
    if (img.currentSrc.startsWith("data:") || getComputedStyle(img).objectFit !== "cover") return;
    const boite = img.getBoundingClientRect();
    if (!boite.width || !boite.height) return;
    const photo = img.naturalWidth / img.naturalHeight;
    const cadre = boite.width / boite.height;
    // « cover » garderait photo/cadre de la hauteur : moins de 80 % → photo entière
    if (photo / cadre < 0.8) setEntiere(true);
  }

  const onError = () => {
    const label = fallbackLabel.toUpperCase().slice(0, 42);
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="450">` +
      `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
      `<stop offset="0" stop-color="#011854"/><stop offset="1" stop-color="#0151d2"/>` +
      `</linearGradient></defs>` +
      `<rect width="800" height="450" fill="url(#g)"/>` +
      `<text x="50%" y="46%" fill="#fff" font-family="Arial Black,Arial" font-size="30" font-weight="bold" text-anchor="middle">DESTINÉES30.NET</text>` +
      `<text x="50%" y="58%" fill="#f6cb09" font-family="Arial" font-size="17" text-anchor="middle">${label}</text>` +
      `</svg>`;
    setCurrent(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    setLoaded(true);
  };

  if (!current) {
    return (
      <div className={`w-full h-full bg-gradient-to-br from-marine to-brand-blue ${className}`} aria-label={alt} role="img" />
    );
  }

  const image = (
    <img
      ref={imgRef}
      src={current}
      srcSet={current === src ? variantesImage(current) : undefined}
      sizes={sizes}
      alt={alt}
      loading={prioritaire ? "eager" : "lazy"}
      fetchPriority={prioritaire ? "high" : "auto"}
      decoding="async"
      onError={onError}
      onLoad={(e) => {
        setLoaded(true);
        verifierCadrage(e.currentTarget);
      }}
      className={`${prioritaire ? "" : `fade-img ${loaded ? "loaded" : ""}`} ${className}${entiere ? " photo-entiere" : ""}`}
      style={entiere ? { objectFit: "contain", objectPosition: "center", position: "relative" } : undefined}
    />
  );

  if (!entiere) return image;
  // Photo entière + fond flou de la même photo (décoratif, ignoré des lecteurs d'écran)
  return (
    <span className="relative block w-full h-full overflow-hidden bg-marine">
      <img
        src={current}
        srcSet={current === src ? variantesImage(current) : undefined}
        sizes={sizes}
        alt=""
        aria-hidden="true"
        decoding="async"
        className="absolute inset-0 w-full h-full object-cover scale-110 blur-xl opacity-60"
      />
      {image}
    </span>
  );
}
