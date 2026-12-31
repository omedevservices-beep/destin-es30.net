"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { appelAPI, getSession } from "@/lib/client-api";
import { formatDate } from "@/lib/utils";
import { ROLE_LABEL, STATUT_LABEL, estDirecteur, type ArticleListe } from "@/lib/store";
import type { Session, StatutArticle } from "@/lib/types";
import { useToast } from "@/components/Toast";
import { supprimerArticle } from "@/lib/suppression-article";

type Stats = {
  articles_publies: number;
  brouillons: number;
  en_relecture: number;
  retires: number;
  vues_totales: number;
  commentaires_en_attente: number;
  abonnes_push: number;
};

type LigneAudit = {
  id: number;
  action: string;
  cible_type: string | null;
  cible_id: string | null;
  details: Record<string, unknown> | null;
  cree_le: string;
};

const COULEURS_STATUT: Record<string, string> = {
  publie: "bg-emerald-50 text-emerald-700 ring-emerald-600/15",
  en_relecture: "bg-amber-50 text-amber-700 ring-amber-600/15",
  retire: "bg-rose-50 text-rose-700 ring-rose-600/15",
  brouillon: "bg-slate-100 text-slate-600 ring-slate-500/10",
};

/** Tableau de bord de rédaction : compteurs et activité réels, sans données fictives. */
export default function DashboardPage() {
  const [session, setSession] = useState<Session | null>(null);
  const toast = useToast();
  const [stats, setStats] = useState<Stats | null>(null);
  const [recents, setRecents] = useState<ArticleListe[]>([]);
  const [audit, setAudit] = useState<LigneAudit[]>([]);
  const [pret, setPret] = useState(false);

  useEffect(() => {
    setSession(getSession());
    let annule = false;
    void (async () => {
      const [st, art, aud] = await Promise.all([
        appelAPI<{ stats: Stats }>("/api/stats", {}, false),
        appelAPI<{ articles: ArticleListe[] }>("/api/articles?limite=5", {}, false),
        appelAPI<{ journaux: LigneAudit[] }>("/api/audit?limite=6", {}, false),
      ]);
      if (annule) return;
      if (st.ok) setStats(st.corps.stats);
      if (art.ok) setRecents(art.corps.articles);
      if (aud.ok) setAudit(aud.corps.journaux);
      setPret(true);
    })();
    return () => { annule = true; };
  }, []);

  const cartes = [
    { label: "Articles publiés", value: stats?.articles_publies, icon: "▤", tone: "text-marine bg-blue-50", href: "/admin/articles" },
    { label: "Brouillons", value: stats?.brouillons, icon: "✎", tone: "text-amber-700 bg-amber-50", href: "/admin/articles?statut=brouillon" },
    { label: "En relecture", value: stats?.en_relecture, icon: "◷", tone: "text-violet-700 bg-violet-50", href: "/admin/articles" },
    { label: "Commentaires en attente", value: stats?.commentaires_en_attente, icon: "◌", tone: "text-rose-700 bg-rose-50", href: "/admin/commentaires" },
    { label: "Abonnés aux alertes", value: stats?.abonnes_push, icon: "⌁", tone: "text-emerald-700 bg-emerald-50", href: "/admin/push" },
    { label: "Vues cumulées", value: stats?.vues_totales, icon: "↗", tone: "text-cyan-700 bg-cyan-50", href: "/admin" },
  ];

  const actions = [
    { title: "Rédiger un article", description: "Créer un nouveau contenu éditorial", href: "/admin/articles/nouveau", icon: "+", tone: "bg-[#fff0f1] text-brand" },
    { title: "Gérer les brouillons", description: "Reprendre et finaliser un article", href: "/admin/articles?statut=brouillon", icon: "✎", tone: "bg-amber-50 text-amber-700" },
    { title: "Modérer les commentaires", description: "Consulter les échanges en attente", href: "/admin/commentaires", icon: "◌", tone: "bg-blue-50 text-marine" },
    { title: "Envoyer une notification", description: "Informer les lecteurs abonnés", href: "/admin/push", icon: "⌁", tone: "bg-emerald-50 text-emerald-700" },
  ];

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-8">
      <section className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-[.2em] text-brand">Pilotage éditorial</p>
          <h2 className="text-3xl font-extrabold tracking-tight text-[#19212b] md:text-[34px]">
            Bonjour{session ? `, ${session.nom_complet}` : ""}
          </h2>
          <p className="mt-1.5 text-sm text-[#75808c]">Voici l’activité récente de votre rédaction.</p>
        </div>
        <Link href="/admin/articles/nouveau" className="inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-3 text-sm font-bold text-white shadow-[0_8px_18px_rgba(203,2,5,.18)] transition hover:-translate-y-0.5 hover:bg-brand-dark">
          <span className="text-lg leading-none">+</span> Nouvel article
        </Link>
      </section>

      <section aria-label="Indicateurs éditoriaux">
        <div className="mb-4 flex items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-[#202833]">Vue d’ensemble</h3>
            <p className="mt-0.5 text-xs text-[#8a939d]">Indicateurs issus de la base de données</p>
          </div>
          <span className="rounded-full bg-white px-3 py-1.5 text-[11px] font-semibold text-[#6c7681] ring-1 ring-[#e7eaed]">{session ? ROLE_LABEL[session.role] : "Administration"}</span>
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {cartes.map((c) => (
            <Link key={c.label} href={c.href} className="group rounded-2xl border border-[#e9edf0] bg-white p-5 shadow-[0_2px_10px_rgba(25,35,45,.025)] transition hover:-translate-y-1 hover:border-[#d7dce1] hover:shadow-[0_14px_32px_rgba(25,35,45,.08)]">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[13px] font-semibold text-[#737e89]">{c.label}</p>
                  <p className="mt-3 text-[32px] font-extrabold leading-none tracking-tight text-[#19212b]">{!pret ? "…" : c.value ?? "—"}</p>
                </div>
                <span className={`grid h-11 w-11 place-items-center rounded-xl text-xl font-bold ${c.tone}`} aria-hidden="true">{c.icon}</span>
              </div>
              <div className="mt-5 flex items-center justify-between border-t border-[#f0f2f4] pt-3 text-xs font-semibold text-[#8a939d]">
                <span>Voir le détail</span><span className="text-base transition group-hover:translate-x-1 group-hover:text-brand">→</span>
              </div>
            </Link>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-4">
          <h3 className="text-lg font-bold text-[#202833]">Actions rapides</h3>
          <p className="mt-0.5 text-xs text-[#8a939d]">Accédez directement aux tâches courantes.</p>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {actions.map((a) => (
            <Link key={a.title} href={a.href} className="group flex min-h-[112px] items-center gap-4 rounded-2xl border border-[#e9edf0] bg-white p-4 transition hover:border-[#d7dce1] hover:shadow-[0_10px_24px_rgba(25,35,45,.07)]">
              <span className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl text-2xl font-semibold ${a.tone}`} aria-hidden="true">{a.icon}</span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-[#202833] group-hover:text-brand">{a.title}</span>
                <span className="mt-1 block text-xs leading-5 text-[#7d8791]">{a.description}</span>
              </span>
              <span className="text-lg text-[#a3abb3] transition group-hover:translate-x-1 group-hover:text-brand" aria-hidden="true">→</span>
            </Link>
          ))}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-5 xl:grid-cols-[1.1fr_.9fr]">
        <div className="overflow-hidden rounded-2xl border border-[#e9edf0] bg-white shadow-[0_2px_10px_rgba(25,35,45,.025)]">
          <div className="flex items-center justify-between gap-3 border-b border-[#edf0f2] px-5 py-4">
            <div><h3 className="text-[15px] font-bold text-[#202833]">Articles récents</h3><p className="mt-0.5 text-xs text-[#8a939d]">Dernières mises à jour éditoriales</p></div>
            <Link href="/admin/articles" className="text-xs font-bold text-brand hover:underline">Tous les articles →</Link>
          </div>
          {recents.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-sm font-semibold text-[#525c67]">{pret ? "Aucun article pour le moment" : "Chargement des articles…"}</p>
              {pret && <Link href="/admin/articles/nouveau" className="mt-3 inline-flex rounded-lg bg-[#fff0f1] px-3.5 py-2 text-xs font-bold text-brand hover:bg-[#ffe4e7]">Rédiger le premier article</Link>}
            </div>
          ) : (
            <ul className="divide-y divide-[#f0f2f4]">
              {recents.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-4 px-5 py-4 transition hover:bg-[#fafbfc]">
                  <Link href={`/admin/articles/${a.slug}`} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-[#27313d] hover:text-brand">{a.titre}</span>
                    <span className="mt-1 block truncate text-xs text-[#89929c]">{a.rubrique_nom} · {a.cree_le ? formatDate(a.cree_le) : "Date inconnue"}</span>
                  </Link>
                  <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ring-1 ${COULEURS_STATUT[a.statut] ?? COULEURS_STATUT.brouillon}`}>
                    {STATUT_LABEL[a.statut] ?? a.statut}
                  </span>
                  {/* Suppression définitive : directeur général uniquement (le serveur re-vérifie) */}
                  {estDirecteur(session?.role) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await supprimerArticle({ slug: a.slug, titre: a.titre, statut: a.statut as StatutArticle }, toast.show);
                        if (ok) setRecents((liste) => liste.filter((x) => x.id !== a.id));
                      }}
                      className="shrink-0 text-xs font-bold text-red-700 hover:underline"
                      aria-label={`Supprimer définitivement « ${a.titre} »`}
                    >
                      Supprimer
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="overflow-hidden rounded-2xl border border-[#e9edf0] bg-white shadow-[0_2px_10px_rgba(25,35,45,.025)]">
          <div className="flex items-center justify-between gap-3 border-b border-[#edf0f2] px-5 py-4">
            <div><h3 className="text-[15px] font-bold text-[#202833]">Activité récente</h3><p className="mt-0.5 text-xs text-[#8a939d]">Journal des actions de l’équipe</p></div>
            <Link href="/admin/audit" className="text-xs font-bold text-brand hover:underline">Ouvrir le journal →</Link>
          </div>
          {audit.length === 0 ? (
            <div className="px-5 py-10 text-center text-sm text-[#7d8791]">{pret ? "Aucune activité enregistrée." : "Chargement du journal…"}</div>
          ) : (
            <ul className="divide-y divide-[#f0f2f4]">
              {audit.map((l) => (
                <li key={l.id} className="flex gap-3 px-5 py-3.5">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-brand" aria-hidden="true" />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[#38424d]">{l.action.replaceAll("_", " ")} <span className="font-normal text-[#8a939d]">{l.cible_type ?? ""}</span></p>
                    <p className="mt-1 text-xs text-[#8a939d]">{formatDate(l.cree_le)}{l.cible_id ? ` · ${l.cible_id.slice(0, 8)}` : ""}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
