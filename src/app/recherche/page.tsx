"use client";

import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Article, Rubrique } from "@/lib/types";
import ArticleCard from "@/components/ArticleCard";
import Reveal from "@/components/Reveal";
import Link from "next/link";
import FilAriane from "@/components/FilAriane";

/** Résultats servis par /api/recherche (plein texte base). */
function versArticle(a: {
  id: string;
  slug: string;
  titre: string;
  chapo: string;
  image_url?: string | null;
  rectifie_le?: string | null;
  urgent?: boolean;
  type: string;
  vues: number;
  publie_le: string;
  rubrique_slug: string;
  rubrique_nom: string;
}): Article {
  return {
    id: a.id,
    slug: a.slug,
    titre: a.titre,
    chapeau: a.chapo,
    contenu: [],
    // Résultat de recherche : carte seulement, sans le corps de l'article
    blocs: [],
    photos: [],
    rubrique: a.rubrique_slug,
    badge: a.urgent ? "Urgent" : a.rubrique_nom,
    auteur: "",
    type_contenu: a.type as Article["type_contenu"],
    statut: "publie",
    urgent: a.urgent,
    image: a.image_url ?? undefined,
    meta_description: a.chapo.slice(0, 160),
    vues: a.vues,
    publie_le: a.publie_le,
    rectifie_le: a.rectifie_le ?? undefined,
    cree_le: a.publie_le,
  };
}

function RechercheInterne() {
  const params = useSearchParams();
  const initial = params.get("q") || "";
  const [q, setQ] = useState(initial);
  const [saisie, setSaisie] = useState(initial);
  const [filtre, setFiltre] = useState("toutes");
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [resultats, setResultats] = useState<Article[]>([]);
  const [etat, setEtat] = useState<"vide" | "chargement" | "pret" | "erreur">("vide");

  useEffect(() => {
    fetch("/api/rubriques")
      .then((r) => r.json())
      .then((d: { rubriques?: Rubrique[] }) => setRubriques(d.rubriques ?? []))
      .catch(() => setRubriques([]));
  }, []);

  const rechercher = useCallback(async (terme: string) => {
    if (!terme.trim()) {
      setResultats([]);
      setEtat("vide");
      return;
    }
    setEtat("chargement");
    try {
      const r = await fetch(`/api/recherche?q=${encodeURIComponent(terme)}&limite=30`);
      if (!r.ok) throw new Error("recherche impossible");
      const d = (await r.json()) as { articles: Parameters<typeof versArticle>[0][] };
      setResultats(d.articles.map(versArticle));
      setEtat("pret");
    } catch {
      setEtat("erreur");
    }
  }, []);

  useEffect(() => {
    void rechercher(initial);
  }, [initial, rechercher]);

  const visibles =
    filtre === "toutes" ? resultats : resultats.filter((a) => a.rubrique === filtre);

  // Hauteur minimale réservée : le pied de page ne remonte pas puis redescend
  // pendant le chargement des rubriques et des résultats (stabilité, CLS).
  return (
    <div className="max-w-[1180px] mx-auto px-4 pt-7 pb-10 min-h-[75vh]">
      <FilAriane className="mb-5" maillons={[{ libelle: "Recherche" }]} />
      <Reveal>
        <h1 className="display text-3xl max-md:text-2xl mb-1.5">Recherche</h1>
        <div className="border-b-2 border-brand mb-6 pb-4" />

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setQ(saisie);
            void rechercher(saisie);
          }}
          className="flex gap-2 mb-4 max-w-xl"
          role="search"
        >
          <input
            value={saisie}
            onChange={(e) => setSaisie(e.target.value)}
            placeholder="Mot-clé, sujet, personne…"
            autoFocus
            className="flex-1 border border-line rounded-lg px-4 py-3 text-[15px] outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition"
          />
          <button type="submit" className="btn-sm bg-brand text-white font-bold px-5 py-3 text-[15px]">
            Rechercher
          </button>
        </form>

        <div className="flex flex-wrap gap-1.5 mb-7">
          <button
            onClick={() => setFiltre("toutes")}
            className={`text-[13px] px-3 py-1.5 rounded-full border transition ${
              filtre === "toutes" ? "bg-brand text-white border-brand font-bold" : "border-line hover:border-brand"
            }`}
          >
            Toutes
          </button>
          {rubriques.map((r) => (
            <button
              key={r.slug}
              onClick={() => setFiltre(r.slug)}
              className={`text-[13px] px-3 py-1.5 rounded-full border transition ${
                filtre === r.slug ? "bg-brand text-white border-brand font-bold" : "border-line hover:border-brand"
              }`}
            >
              {r.nom.replace("Actualité ", "")}
            </button>
          ))}
        </div>

        {etat === "vide" || q.trim() === "" ? (
          <div className="bg-soft border border-line rounded-lg p-10 text-center text-muted">
            <p className="text-4xl mb-3">🔎</p>
            <p>Saisissez un mot-clé pour explorer les archives de DESTINÉES30.NET.</p>
          </div>
        ) : etat === "chargement" ? (
          <div className="bg-soft border border-line rounded-lg p-10 text-center text-muted">
            Recherche en cours…
          </div>
        ) : etat === "erreur" ? (
          <div className="bg-soft border border-line rounded-lg p-10 text-center">
            <p className="font-semibold">La recherche est momentanément indisponible.</p>
          </div>
        ) : visibles.length === 0 ? (
          <div className="bg-soft border border-line rounded-lg p-10 text-center">
            <p className="text-4xl mb-3">😕</p>
            <p className="font-semibold">Aucun résultat pour « {q} ».</p>
            <p className="text-muted text-sm mt-1.5">
              Essayez un autre terme ou parcourez nos{" "}
              <Link href="/" className="text-brand underline">
                rubriques
              </Link>
              .
            </p>
          </div>
        ) : (
          <>
            <p className="text-muted text-[14.5px] mb-4">
              {visibles.length} résultat{visibles.length > 1 ? "s" : ""} pour « {q} »
            </p>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
              {visibles.map((a) => (
                <ArticleCard key={a.id} article={a} variant="grid" />
              ))}
            </div>
          </>
        )}
      </Reveal>
    </div>
  );
}

export default function RecherchePage() {
  return (
    <Suspense fallback={<div className="max-w-[1180px] mx-auto px-4 py-10 min-h-[75vh] text-muted">Chargement…</div>}>
      <RechercheInterne />
    </Suspense>
  );
}
