"use client";

import { useEffect, useRef, useState } from "react";
import { variantesImage } from "@/lib/images";

/** Image avec fondu au chargement + repli SVG hors-ligne (réseau indisponible).
 *  L'image prioritaire (la première visible) s'affiche sans fondu : avec le fondu,
 *  elle restait invisible jusqu'au chargement du JavaScript (≈ 2,5 s de plus sur 4G).
 *
 *  Cadrage (révisé le 2026-12-25, à la demande du fondateur) :
 *  - plus AUCUNE bande floue : la photo n'est plus jamais réduite au centre d'un
 *    cadre trop large. Là où le cadre peut épouser la photo (page d'article,
 *    photo dans le texte, carte « Dernière actualité »), le parent donne au cadre
 *    les proportions de la photo (voir PhotosArticle et la page d'accueil) ;
 *  - dans un cadre fixe (grilles, vignettes), la photo REMPLIT le cadre (cover).
 *    Quand c'est la hauteur qui dépasse (photo verticale ou carrée), le cadrage
 *    se place au tiers haut de la photo (« 50 % 30 % ») au lieu du centre : on
 *    garde les visages et les têtes, on sacrifie plutôt le bas (jambes, sol).
 *  - largeur / hauteur : dimensions réelles, transmises au navigateur pour qu'il
 *    réserve la bonne place avant le chargement (pas de saut de page). */
export default function SafeImage({
  src,
  alt,
  fallbackLabel = "DESTINÉES30.NET",
  className = "",
  prioritaire = false,
  sizes = "100vw",
  adapter = true,
  largeur,
  hauteur,
}: {
  src?: string;
  alt: string;
  fallbackLabel?: string;
  className?: string;
  /** Image visible dès l'ouverture (première diapo) : chargée tout de suite, en priorité haute */
  prioritaire?: boolean;
  /** Largeur affichée de l'image (attribut sizes), pour choisir la bonne version */
  sizes?: string;
  /** Point de cadrage adapté aux photos verticales dans un cadre « cover » (désactivable) */
  adapter?: boolean;
  /** Dimensions réelles de la photo (pixels), si elles sont connues */
  largeur?: number;
  hauteur?: number;
}) {
  const [loaded, setLoaded] = useState(false);
  // Vrai quand le cadre « cover » coupe la photo en hauteur (photo verticale ou carrée)
  const [recadreeHaut, setRecadreeHaut] = useState(false);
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

  /** Dans un cadre « cover », place le cadrage au tiers haut si la photo est
   *  coupée en hauteur (elle est proportionnellement plus haute que son cadre). */
  function verifierCadrage(img: HTMLImageElement) {
    if (!adapter || recadreeHaut || !img.naturalWidth || !img.naturalHeight) return;
    if (img.currentSrc.startsWith("data:") || getComputedStyle(img).objectFit !== "cover") return;
    const boite = img.getBoundingClientRect();
    if (!boite.width || !boite.height) return;
    const photo = img.naturalWidth / img.naturalHeight;
    const cadre = boite.width / boite.height;
    // Coupe en hauteur d'au moins 5 % : visages d'abord
    if (photo / cadre < 0.95) setRecadreeHaut(true);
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

  return (
    <img
      ref={imgRef}
      src={current}
      srcSet={current === src ? variantesImage(current, largeur) : undefined}
      sizes={sizes}
      alt={alt}
      width={current === src ? largeur : undefined}
      height={current === src ? hauteur : undefined}
      loading={prioritaire ? "eager" : "lazy"}
      fetchPriority={prioritaire ? "high" : "auto"}
      decoding="async"
      onError={onError}
      onLoad={(e) => {
        setLoaded(true);
        verifierCadrage(e.currentTarget);
      }}
      className={`${prioritaire ? "" : `fade-img ${loaded ? "loaded" : ""}`} ${className}${recadreeHaut ? " photo-recadree-haut" : ""}`}
      style={recadreeHaut ? { objectPosition: "50% 30%" } : undefined}
    />
  );
}
