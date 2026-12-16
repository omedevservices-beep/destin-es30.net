"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { Rubrique } from "@/lib/types";
import { useToast } from "./Toast";
import { RESEAUX } from "@/lib/reseaux";

// Secours visible si le serveur n'a temporairement pas pu charger la taxonomie.
// Mêmes slugs et même ordre que supabase/migrations/0021_rubriques_reference.sql.
const RUBRIQUES_SECOURS: Rubrique[] = [
  ["actualite", "Actualité"], ["analyse", "Analyse"], ["securite", "Sécurité"], ["politique", "Politique"],
  ["education", "Éducation"], ["environnement", "Environnement"], ["provinces", "Provinces"], ["national", "National"],
  ["sante", "Santé"], ["finances", "Finances"], ["budget", "Budget"], ["enquete", "Enquête"],
  ["transport", "Transport"], ["sport", "Sport"], ["mines", "Mines"], ["medias", "Médias"],
  ["societe", "Société"], ["justice", "Justice"], ["energie", "Énergie"], ["agriculture", "Agriculture"],
  ["genre", "Genre"], ["defense", "Défense"], ["social", "Social"], ["diplomatie", "Diplomatie"],
  ["infrastructures", "Infrastructures"], ["afrique", "Afrique"], ["international", "Monde"], ["economie", "Économie"],
  ["entrepreneuriat", "Entrepreneuriat"], ["religion", "Religion"], ["action-humanitaire", "Action humanitaire"],
  ["science", "Science"], ["communication", "Communication"], ["developpement", "Développement"], ["culture", "Culture"],
].map(([slug, nom], ordre) => ({ slug, nom, ordre: ordre + 1, description: "", couleur: "" }));

/** Barre de navigation — les rubriques viennent de la base (props). */
export default function Header({ rubriques }: { rubriques: Rubrique[] }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [q, setQ] = useState("");
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const rubriquesAffichees = rubriques.length > 0 ? rubriques : RUBRIQUES_SECOURS;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
    // Échap ferme le menu mobile (attendu au clavier)
    const surTouche = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    if (open) window.addEventListener("keydown", surTouche);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", surTouche);
    };
  }, [open]);

  const onSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!q.trim()) {
      toast.show("Saisissez un mot-clé pour rechercher");
      return;
    }
    router.push(`/recherche?q=${encodeURIComponent(q.trim())}`);
  };

  return (
    <>
      <header
        className={`sticky top-0 z-[1030] bg-white transition-shadow duration-300 ${
          scrolled ? "shadow-[0_6px_18px_rgba(0,0,0,.12)]" : ""
        }`}
      >
        {/* ---- Header top : logo + recherche + burger ---- */}
        <div className="border-b border-line">
          <div className="max-w-[1180px] mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
            <button
              className="md:hidden p-1.5 flex shrink-0 flex-col gap-[5px]"
              onClick={() => setOpen(true)}
              aria-label="Ouvrir le menu"
              aria-expanded={open}
            >
              <span className="block w-[26px] h-[3px] bg-ink rounded" />
              <span className="block w-[26px] h-[3px] bg-ink rounded" />
              <span className="block w-[26px] h-[3px] bg-ink rounded" />
            </button>
            <Link
              href="/"
              className="group flex flex-col leading-none transition-transform duration-300 hover:-translate-y-px max-md:flex-1 max-md:items-center"
              aria-label="DESTINÉES30.NET — accueil"
            >
              <span className="display text-[26px] max-sm:text-[21px] text-brand-blue">
                DESTINÉES30<em className="not-italic text-brand">.NET</em>
              </span>
              <span className="text-[9.5px] tracking-[3.5px] text-muted font-semibold uppercase mt-1 transition-all duration-300 group-hover:tracking-[5px]">
                Presse écrite en ligne
              </span>
            </Link>

            <form onSubmit={onSearch} className="hidden md:flex items-center gap-2" role="search">
              <input
                type="text"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Rechercher sur DESTINÉES30.NET"
                aria-label="Rechercher"
                className="border border-line rounded-lg px-3.5 py-2 text-sm w-[250px] focus:w-[310px] outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition-all duration-300"
              />
              <button type="submit" aria-label="Lancer la recherche" className="p-1">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="w-5 h-5 text-muted hover:text-brand-blue transition" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <path d="m20 20-3.5-3.5" />
                </svg>
              </button>
            </form>

            <Link href="/recherche" className="md:hidden p-1.5" aria-label="Rechercher">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="w-6 h-6 text-ink" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
            </Link>
          </div>
        </div>

        {/* ---- Barre de navigation marine (desktop) ---- */}
        <nav className="hidden md:block bg-marine border-b-[3px] border-brand-gold navbar-principale scroll-x" aria-label="Rubriques principales">
          <ul className="flex flex-row px-1.5">
            {rubriquesAffichees.map((r, i) => {
              const actif = pathname === `/rubrique/${r.slug}`;
              return (
                <li key={r.slug} className="shrink-0">
                  <Link
                    href={`/rubrique/${r.slug}`}
                    style={{ animationDelay: `${Math.min(i * 16, 480)}ms` }}
                    aria-current={actif ? "page" : undefined}
                    className={`text-white font-bold text-[14.5px] whitespace-nowrap inline-block px-[18px] py-3 text-center relative transition-colors duration-200 hover:bg-marine-hover group ${
                      actif ? "bg-marine-hover" : ""
                    }`}
                  >
                    {r.nom}
                    <span
                      className={`absolute left-[18px] right-[18px] bottom-1.5 h-0.5 bg-brand-gold origin-left transition-transform duration-300 ease-out group-hover:scale-x-100 ${
                        actif ? "scale-x-100" : "scale-x-0"
                      }`}
                    />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
      </header>

      {/* ---- Offcanvas mobile ---- */}
      <div className={`overlay ${open ? "show" : ""}`} onClick={() => setOpen(false)} aria-hidden="true" />
      {/* Menu fermé = inert : ses liens sortent de l'ordre de tabulation (WCAG 2.4.3) */}
      <aside
        className={`offcanvas ${open ? "open" : ""}`}
        aria-hidden={!open}
        inert={!open}
        aria-label="Menu des rubriques"
      >
        <div className="p-5 pb-3.5">
          {/* Réseaux : seuls ceux dont l'adresse est configurée (lib/reseaux.ts) */}
          {RESEAUX.length > 0 && (
            <div className="flex gap-4 mb-4">
              {RESEAUX.map((r) => (
                <a
                  key={r.nom}
                  href={r.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${r.nom} (nouvel onglet)`}
                  className="text-white flex transition hover:-translate-y-0.5"
                >
                  <svg viewBox="0 0 24 24" fill="currentColor" className="w-7 h-7" aria-hidden="true">
                    <path d={r.icone} />
                  </svg>
                </a>
              ))}
            </div>
          )}
          <div className="flex w-full justify-between items-center">
            <h2 className="display text-white text-[22px]">Rubriques</h2>
            <button className="text-white text-3xl leading-none transition hover:rotate-90" onClick={() => setOpen(false)} aria-label="Fermer le menu">
              &times;
            </button>
          </div>
        </div>
        <div className="px-5 pb-10">
          {rubriquesAffichees.map((r, i) => (
            <Link
              key={r.slug}
              href={`/rubrique/${r.slug}`}
              onClick={() => setOpen(false)}
              style={{ animationDelay: `${Math.min(i * 25, 700)}ms` }}
              aria-current={pathname === `/rubrique/${r.slug}` ? "page" : undefined}
              className="oc-link text-white text-[24px] font-medium block py-2.5 border-b border-white/20 transition hover:pl-2.5 hover:bg-marine-hover"
            >
              {r.nom}
            </Link>
          ))}
        </div>
      </aside>
    </>
  );
}
