"use client";

/** Fil d'actualité « À la une » — défilement infini, pause au survol (CSS),
 *  arrêt complet si le lecteur demande moins d'animations (globals.css).
 *  Titres servis depuis la base (props du layout racine). */
export default function Ticker({ items }: { items: string[] }) {
  const titres = items.length ? items : ["Aucune actualité pour le moment"];
  // La liste est dupliquée pour une boucle sans trou ; la copie est masquée
  // aux lecteurs d'écran pour qu'ils n'entendent chaque titre qu'une fois.
  const boucle = items.length ? [...titres, ...titres] : titres;
  return (
    <div className="news-ticker" role="region" aria-label="Fil d'actualité à la une">
      <div className="label">À la une</div>
      <div className="ticker">
        <div className="ticker__move">
          {boucle.map((t, i) => (
            <span key={i} className="ticker__item" aria-hidden={i >= titres.length ? true : undefined}>
              {t}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
