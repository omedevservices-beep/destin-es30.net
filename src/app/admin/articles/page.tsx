"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { appelAPI, getSession } from "@/lib/client-api";
import { chargerTousLesArticles } from "@/lib/articles-admin";
import { STATUT_LABEL, estDirecteur, peutPublier, type ArticleListe } from "@/lib/store";
import { supprimerArticle } from "@/lib/suppression-article";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import type { Session, StatutArticle } from "@/lib/types";

const FILTRES: { id: "tous" | StatutArticle; label: string }[] = [
  { id: "tous", label: "Tous" },
  { id: "brouillon", label: "Brouillons" },
  { id: "en_relecture", label: "En relecture" },
  { id: "publie", label: "Publiés" },
  { id: "retire", label: "Retirés" },
];

/** Liste des articles + workflow éditorial réel (RPC via l'API). */
export default function ArticlesAdminPage() {
  const [session, setSessionState] = useState<Session | null>(null);
  const [filtre, setFiltre] = useState<"tous" | StatutArticle>("tous");
  const [articles, setArticles] = useState<ArticleListe[]>([]);
  const [pret, setPret] = useState(false);
  const toast = useToast();
  const { show } = toast; // fonction stable (l’objet, lui, change à chaque message)

  const charger = useCallback(async () => {
    const r = await chargerTousLesArticles();
    if (r.ok) setArticles(r.articles);
    else show(r.message);
    setPret(true);
  }, [show]);

  useEffect(() => {
    setSessionState(getSession());
    // Filtre demandé par le tableau de bord (« ?statut=brouillon »)
    const demande = new URLSearchParams(window.location.search).get("statut");
    const connu = FILTRES.find((f) => f.id === demande);
    if (connu) setFiltre(connu.id);
    void charger();
  }, [charger]);

  const lignes = articles
    .map((a) => ({
      id: a.id,
      slug: a.slug,
      titre: a.titre,
      rubrique: a.rubrique_nom,
      auteur: a.auteur_nom ?? "—",
      date: a.cree_le,
      statut: a.statut as StatutArticle,
      href: `/admin/articles/${a.slug}`,
    }))
    .filter((l) => filtre === "tous" || l.statut === filtre);

  const changerStatut = async (
    slug: string,
    titre: string,
    statut: StatutArticle,
    statutActuel: StatutArticle,
  ) => {
    if (statut === "retire") {
      const motif = window.prompt("Motif du retrait (3 caractères minimum) :");
      if (!motif || motif.trim().length < 3) {
        toast.show("Retrait annulé — motif obligatoire");
        return;
      }
      const r = await appelAPI(`/api/articles/${slug}/workflow`, {
        method: "POST",
        corps: { action: "retirer", motif: motif.trim() },
      }, false);
      if (!r.ok) return toast.show(r.message);
    } else {
      // Le workflow exige brouillon → en_relecture → publié.
      // Depuis la liste, soumettre automatiquement les brouillons avant publication.
      if (statutActuel === "brouillon") {
        const soumission = await appelAPI(`/api/articles/${slug}/workflow`, {
          method: "POST",
          corps: { action: "soumettre" },
        }, false);
        if (!soumission.ok) return toast.show(soumission.message);
      }
      const publication = await appelAPI(`/api/articles/${slug}/workflow`, {
        method: "POST",
        corps: { action: "publier" },
      }, false);
      if (!publication.ok) return toast.show(publication.message);
    }
    toast.show(`Article mis à jour : ${STATUT_LABEL[statut]}`);
    await charger();
  };

  const autorise = peutPublier(session?.role);
  // Suppression définitive : directeur général uniquement (le serveur re-vérifie)
  const peutSupprimer = estDirecteur(session?.role);

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="display text-2xl">Articles</h1>
          <p className="text-muted text-[14px]">Workflow : brouillon → en relecture → publié → retiré</p>
        </div>
        <Link href="/admin/articles/nouveau" className="btn-sm bg-brand text-white font-bold px-4 py-2.5">
          + Nouvel article
        </Link>
      </div>

      {/* Filtres */}
      <div className="flex flex-wrap gap-1.5 mb-4">
        {FILTRES.map((f) => (
          <button
            key={f.id}
            onClick={() => setFiltre(f.id)}
            className={`text-[13px] px-3 py-1.5 rounded-full border transition ${
              filtre === f.id ? "bg-brand text-white border-brand font-bold" : "border-line hover:border-brand"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Tableau */}
      <div className="bg-white border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left text-[14px] min-w-[680px]">
          <thead className="bg-soft text-[12.5px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Titre</th>
              <th className="px-4 py-3">Rubrique</th>
              <th className="px-4 py-3">Auteur</th>
              <th className="px-4 py-3">Statut</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {lignes.map((l) => (
              <tr key={l.id} className="hover:bg-soft/60">
                <td className="px-4 py-3 max-w-[280px]">
                  <p className="font-medium truncate">{l.titre}</p>
                  <p className="text-[12px] text-muted">{formatDate(l.date)}</p>
                </td>
                <td className="px-4 py-3 text-muted">{l.rubrique}</td>
                <td className="px-4 py-3 text-muted text-[13px]">{l.auteur}</td>
                <td className="px-4 py-3">
                  <span
                    className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${
                      l.statut === "publie"
                        ? "bg-green-100 text-green-700"
                        : l.statut === "en_relecture"
                          ? "bg-amber-100 text-amber-700"
                          : l.statut === "retire"
                            ? "bg-red-100 text-red-700"
                            : "bg-slate-100 text-slate-600"
                    }`}
                  >
                    {STATUT_LABEL[l.statut]}
                  </span>
                </td>
                <td className="px-4 py-3 text-right whitespace-nowrap">
                  <Link href={l.href} className="text-brand font-semibold hover:underline mr-3">
                    Modifier
                  </Link>
                  {autorise && (l.statut === "brouillon" || l.statut === "en_relecture") && (
                    <button
                      onClick={() => void changerStatut(l.slug, l.titre, "publie", l.statut)}
                      className="text-green-700 font-semibold hover:underline mr-3"
                    >
                      Publier
                    </button>
                  )}
                  {l.statut === "publie" && (
                    <button
                      onClick={() => void changerStatut(l.slug, l.titre, "retire", l.statut)}
                      className="text-amber-700 font-semibold hover:underline mr-3"
                    >
                      Retirer
                    </button>
                  )}
                  {peutSupprimer && (
                    <button
                      type="button"
                      onClick={async () => {
                        if (await supprimerArticle(l, toast.show)) await charger();
                      }}
                      className="text-red-700 font-semibold hover:underline"
                      aria-label={`Supprimer définitivement « ${l.titre} »`}
                    >
                      Supprimer
                    </button>
                  )}
                </td>
              </tr>
            ))}
            {!pret && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  Chargement…
                </td>
              </tr>
            )}
            {pret && lignes.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  Aucun article dans ce filtre.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {!autorise && (
        <p className="text-[13px] text-muted mt-3 italic">
          ⚠️ Votre rôle permet de rédiger et soumettre ; la publication finale appartient au Directeur
          général et au rédacteur en chef (matrice du cahier, §3.3).
        </p>
      )}
    </div>
  );
}
