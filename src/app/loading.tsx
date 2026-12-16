/**
 * Écran d'attente affiché instantanément pendant le chargement d'une page
 * (Next l'utilise comme repli Suspense). Il reprend la grille du site
 * (colonne latérale + colonne principale) pour éviter tout saut visuel.
 * Animation désactivée si le lecteur demande moins de mouvement.
 */
function Bloc({ className = "" }: { className?: string }) {
  return <div className={`bg-soft rounded motion-safe:animate-pulse ${className}`} />;
}

export default function Chargement() {
  return (
    <div className="max-w-[1180px] mx-auto px-4 pt-6 md:pt-10 pb-10" role="status" aria-live="polite">
      <span className="sr-only">Chargement de la page…</span>
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)] gap-8" aria-hidden="true">
        {/* Colonne principale */}
        <div className="lg:order-2 space-y-4">
          <Bloc className="h-[34px]" />
          <Bloc className="aspect-video" />
          <Bloc className="h-5 w-28" />
          <Bloc className="h-9 w-11/12" />
          <Bloc className="h-4 w-1/2" />
          <Bloc className="h-4" />
          <Bloc className="h-4" />
          <Bloc className="h-4 w-4/5" />
        </div>
        {/* Colonne latérale */}
        <div className="lg:order-1 space-y-3">
          <Bloc className="h-6 w-40" />
          {Array.from({ length: 6 }, (_, i) => (
            <Bloc key={i} className="h-5" />
          ))}
        </div>
      </div>
    </div>
  );
}
