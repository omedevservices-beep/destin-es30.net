import Link from "next/link";
import type { Rubrique } from "@/lib/types";
import { RESEAUX } from "@/lib/reseaux";

// Liens de la rédaction et liens légaux (pages internes existantes uniquement).
const REDACTION = [
  { href: "/a-propos", label: "Qui sommes-nous" },
  { href: "/charte", label: "Charte éditoriale" },
  { href: "/droit-de-reponse", label: "Droit de réponse" },
  { href: "/contact", label: "Contacter la rédaction" },
];
const LEGAL = [
  { href: "/mentions-legales", label: "Mentions légales" },
  { href: "/mentions-legales#donnees-personnelles", label: "Données personnelles" },
  { href: "/rss.xml", label: "Flux RSS" },
];

/** Titre de colonne : petit filet jaune au-dessus (identité DESTINÉES30). */
function TitreColonne({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="text-white text-[13px] font-bold uppercase tracking-[2px] mb-4 pt-3 border-t-2 border-brand-gold w-fit">
      {children}
    </h2>
  );
}

/**
 * Pied de page propre à DESTINÉES30.NET : fond marine, bandeau tricolore
 * (bleu roi, jaune, rouge) en haut, quatre colonnes sur grand écran,
 * empilées sur mobile. Contrastes : blanc/marine 16,67:1, marine-clair/marine 11,38:1.
 */
export default function Footer({ rubriques = [] }: { rubriques?: Rubrique[] }) {
  // On montre les huit premières rubriques (ordre éditorial de la base).
  const rubriquesPied = rubriques.slice(0, 8);
  const annee = new Date().getFullYear();

  return (
    <footer className="bg-marine text-marine-clair mt-14" aria-labelledby="pied-titre">
      {/* Bandeau tricolore inspiré des visuels de la marque */}
      <div className="h-1.5 grid grid-cols-[3fr_1fr_3fr]" aria-hidden="true">
        <span className="bg-brand-blue" />
        <span className="bg-brand-gold" />
        <span className="bg-brand" />
      </div>

      <div className="max-w-[1180px] mx-auto px-4 py-12 grid gap-10 sm:grid-cols-2 lg:grid-cols-[1.4fr_1fr_1fr_1fr]">
        {/* ---- Identité + réseaux ---- */}
        <div>
          <h2 id="pied-titre" className="sr-only">
            Informations sur DESTINÉES30.NET
          </h2>
          <Link href="/" className="inline-block" aria-label="DESTINÉES30.NET — accueil">
            <span className="display text-[26px] text-white leading-none">
              DESTINÉES30<span className="text-brand-gold">.NET</span>
            </span>
            <span className="block text-[10px] tracking-[3px] font-semibold uppercase mt-2 text-ciel">
              Presse écrite en ligne · Bandundu — Kwilu
            </span>
          </Link>
          <p className="mt-5 text-[14.5px] leading-relaxed max-w-[340px]">
            Média en ligne d&apos;informations générales, d&apos;enquêtes et d&apos;analyses sur la
            République démocratique du Congo et la province du Kwilu.
          </p>
          {RESEAUX.length > 0 && (
            <ul className="flex gap-3 mt-6" aria-label="Nos réseaux sociaux">
              {RESEAUX.map((r) => (
                <li key={r.nom}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`${r.nom} (nouvel onglet)`}
                    className="flex w-10 h-10 items-center justify-center rounded-full bg-marine-hover text-white transition hover:bg-brand-blue"
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" className="w-[18px] h-[18px]" aria-hidden="true">
                      <path d={r.icone} />
                    </svg>
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ---- Rubriques ---- */}
        {rubriquesPied.length > 0 && (
          <nav aria-label="Rubriques (pied de page)">
            <TitreColonne>Rubriques</TitreColonne>
            <ul className="space-y-2 text-[14.5px]">
              {rubriquesPied.map((r) => (
                <li key={r.slug}>
                  <Link href={`/rubrique/${r.slug}`} className="hover:text-white hover:underline underline-offset-4">
                    {r.nom}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}

        {/* ---- La rédaction ---- */}
        <nav aria-label="La rédaction">
          <TitreColonne>La rédaction</TitreColonne>
          <ul className="space-y-2 text-[14.5px]">
            {REDACTION.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-white hover:underline underline-offset-4">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {/* ---- Informations légales ---- */}
        <nav aria-label="Informations légales">
          <TitreColonne>Informations</TitreColonne>
          <ul className="space-y-2 text-[14.5px]">
            {LEGAL.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="hover:text-white hover:underline underline-offset-4">
                  {l.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </div>

      {/* ---- Barre basse ---- */}
      <div className="border-t border-white/10">
        <div className="max-w-[1180px] mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-2 text-[13px]">
          <p>© {annee} DESTINÉES30.NET — Tous droits réservés.</p>
          <Link href="/admin" className="hover:text-white hover:underline underline-offset-4">
            Espace rédaction
          </Link>
        </div>
      </div>
    </footer>
  );
}
