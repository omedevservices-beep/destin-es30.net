import Link from "next/link";

export default function NotFound() {
  return (
    <div className="max-w-[700px] mx-auto px-4 py-16 text-center">
      <p className="display text-[80px] text-brand leading-none">404</p>
      <h1 className="display text-2xl mt-4 mb-3">Page introuvable</h1>
      <p className="text-muted mb-8">
        La page que vous recherchez n&apos;existe pas ou a été déplacée. Explorez nos rubriques ou
        revenez à l&apos;accueil.
      </p>
      <div className="flex justify-center gap-3 flex-wrap">
        <Link href="/" className="btn-sm bg-brand text-white font-bold px-5 py-2.5 text-[15px]">
          Retour à l&apos;accueil
        </Link>
        <Link href="/recherche" className="btn-sm bg-white border-line text-ink px-5 py-2.5 text-[15px]">
          🔎 Rechercher un article
        </Link>
      </div>
    </div>
  );
}
