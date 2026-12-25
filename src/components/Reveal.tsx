"use client";

import { useEffect, useRef, useState } from "react";

/** Révélation au scroll (style AOS) : IntersectionObserver.
 *
 *  Le bloc devient visible dès que son PREMIER pixel entre à l'écran (seuil 0).
 *  Correctif du 2026-12-25 : avec l'ancien seuil de 12 %, un bloc plus de huit
 *  fois plus haut que l'écran (corps d'un article long sur téléphone, ~6 000 px)
 *  ne pouvait jamais atteindre ces 12 % : il restait à opacité 0, d'où les
 *  articles « sans corps » constatés en production. Sans JavaScript, la règle
 *  <noscript> du layout rend tous les blocs visibles. */
export default function Reveal({
  children,
  className = "",
  delay = 0,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            setVisible(true);
            io.unobserve(en.target);
          }
        });
      },
      // Seuil 0 : quelle que soit la hauteur du bloc, il est révélé dès qu'il
      // apparaît. La marge basse garde l'effet d'apparition un peu après le bord.
      { threshold: 0, rootMargin: "0px 0px -40px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`reveal ${visible ? "visible" : ""} ${className}`}
      style={delay ? { transitionDelay: `${delay}ms` } : undefined}
    >
      {children}
    </div>
  );
}
