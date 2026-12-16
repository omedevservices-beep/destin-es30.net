"use client";

// =====================================================================
// Gestion des commentaires — espace rédaction (refonte du 16/12/2026).
//
// La rédaction voit TOUS les commentaires (visiteurs et comptes), quel
// que soit leur statut : rien n'est perdu ni masqué pour elle, sauf
// suppression définitive volontaire (tracée au journal d'audit).
//
//  · compteurs par statut, onglets, recherche (auteur ou texte), filtre
//    par article, pagination ;
//  · chaque commentaire : auteur (visiteur / compte), date et heure,
//    article (lien direct), texte intégral, motif, texte d'origine si
//    modifié ;
//  · actions : approuver, rejeter, masquer, bannir (modérateurs) ;
//    modifier, supprimer définitivement (direction : DG + rédacteur en chef) ;
//  · historique de chaque commentaire (journal d'audit, direction) ;
//  · ouverture directe sur un onglet (?onglet=signale) depuis la cloche
//    de notifications, et rechargement automatique quand elle signale
//    un nouveau commentaire.
// Les droits sont vérifiés par le serveur et la base, pas par cet écran.
// =====================================================================
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { appelAPI } from "@/lib/client-api";
import { formatDate, formatHeure } from "@/lib/utils";
import { useToast } from "@/components/Toast";

type Ligne = {
  id: string;
  contenu: string;
  statut: "en_attente" | "approuve" | "refuse" | "signale" | "masque";
  cree_le: string;
  modifie_le: string;
  motif: string | null;
  signalements: number;
  contenu_original: string | null;
  auteur: string;
  visiteur: boolean;
  auteur_role: string | null;
  modifie_par: string | null;
  article_slug: string;
  article_titre: string;
  article_statut: string;
};
type Reponse = {
  commentaires: Ligne[];
  total: number;
  compteurs: Record<string, number>;
  articles: { slug: string; titre: string; n: number }[];
  peut_gerer: boolean;
};

/** Une entrée du journal d'audit concernant un commentaire. */
type EntreeHistorique = {
  id: string;
  action: string;
  cree_le: string;
  acteur: string;
  acteur_role: string | null;
  details: Record<string, unknown> | null;
};

/** Libellés lisibles des actions du journal. */
const LIBELLE_ACTION: Record<string, string> = {
  moderation_commentaire: "Décision de modération",
  modification_commentaire: "Texte modifié",
  suppression_commentaire: "Supprimé définitivement",
  bannissement_visiteur: "Visiteur banni",
  bannissement: "Compte banni",
};
const LIBELLE_DECISION: Record<string, string> = { approuver: "approuvé", refuser: "rejeté", masquer: "masqué" };
const LIBELLE_STATUT: Record<string, string> = {
  en_attente: "en attente",
  approuve: "publié",
  refuse: "rejeté",
  signale: "signalé",
  masque: "masqué",
};

/** Résumé d'une entrée du journal en une phrase. */
function resumeHistorique(e: EntreeHistorique): string {
  const d = e.details ?? {};
  const motif = typeof d.motif === "string" && d.motif ? ` — motif : ${d.motif}` : "";
  if (e.action === "moderation_commentaire") {
    const decision = LIBELLE_DECISION[String(d.action)] ?? String(d.action ?? "");
    const avant = d.statut_avant ? ` (était ${LIBELLE_STATUT[String(d.statut_avant)] ?? d.statut_avant})` : "";
    return `Commentaire ${decision}${avant}${motif}`;
  }
  return (LIBELLE_ACTION[e.action] ?? e.action) + motif;
}

const ONGLETS = [
  { id: "tous", label: "Tous" },
  { id: "en_attente", label: "En attente" },
  { id: "approuve", label: "Publiés" },
  { id: "refuse", label: "Rejetés" },
  { id: "signale", label: "Signalés" },
  { id: "masque", label: "Masqués" },
] as const;

const PASTILLE: Record<Ligne["statut"], { libelle: string; cls: string }> = {
  en_attente: { libelle: "En attente", cls: "bg-amber-100 text-amber-800" },
  approuve: { libelle: "Publié", cls: "bg-green-100 text-green-800" },
  refuse: { libelle: "Rejeté", cls: "bg-red-100 text-red-700" },
  signale: { libelle: "Signalé", cls: "bg-orange-100 text-orange-800" },
  masque: { libelle: "Masqué", cls: "bg-gray-200 text-gray-700" },
};

const PAR_PAGE = 25;

/** Page : la lecture de l'adresse (?onglet=) exige une frontière Suspense. */
export default function GestionCommentairesPage() {
  return (
    <Suspense fallback={<p className="text-muted text-[14px]">Chargement…</p>}>
      <GestionCommentaires />
    </Suspense>
  );
}

function GestionCommentaires() {
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number]["id"]>("en_attente");
  const [recherche, setRecherche] = useState("");
  const [q, setQ] = useState(""); // recherche appliquée (après validation)
  const [article, setArticle] = useState("");
  const [page, setPage] = useState(1);
  const [donnees, setDonnees] = useState<Reponse | null>(null);
  const [erreurAcces, setErreurAcces] = useState<string | null>(null);
  const [enEdition, setEnEdition] = useState<{ id: string; texte: string } | null>(null);
  const [occupe, setOccupe] = useState<string | null>(null);
  const toast = useToast();
  const parametres = useSearchParams();
  // Historique ouvert : identifiant du commentaire + entrées (null = en cours)
  const [historique, setHistorique] = useState<{ id: string; entrees: EntreeHistorique[] | null } | null>(null);

  const charger = useCallback(async () => {
    const params = new URLSearchParams({ statut: onglet, page: String(page), limite: String(PAR_PAGE) });
    if (q) params.set("q", q);
    if (article) params.set("article", article);
    const r = await appelAPI<Reponse>(`/api/comments?${params}`, {}, false);
    if (r.ok) {
      setDonnees(r.corps);
      setErreurAcces(null);
    } else {
      setErreurAcces(r.statut === 403 ? "Gestion des commentaires réservée à la rédaction." : r.message);
    }
  }, [onglet, page, q, article]);

  useEffect(() => {
    void charger();
  }, [charger]);

  // Onglet demandé dans l'adresse (lien de la cloche : ?onglet=signale)
  useEffect(() => {
    const demande = parametres.get("onglet");
    if (demande && ONGLETS.some((o) => o.id === demande)) {
      setOnglet(demande as (typeof ONGLETS)[number]["id"]);
      setPage(1);
    }
  }, [parametres]);

  // La cloche a vu arriver un commentaire : liste et compteurs à jour
  useEffect(() => {
    const surNouveau = () => void charger();
    window.addEventListener("d30:nouveau-commentaire", surNouveau);
    return () => window.removeEventListener("d30:nouveau-commentaire", surNouveau);
  }, [charger]);

  /** Recharge la liste puis prévient la cloche (compteurs du menu). */
  const rafraichir = async () => {
    await charger();
    window.dispatchEvent(new Event("d30:commentaires-maj"));
  };

  /** Affiche / masque l'historique d'un commentaire (journal d'audit). */
  const basculerHistorique = async (id: string) => {
    if (historique?.id === id) return setHistorique(null);
    setHistorique({ id, entrees: null });
    const r = await appelAPI<{ historique: EntreeHistorique[] }>(`/api/comments/${id}/historique`, {}, false);
    if (!r.ok) {
      setHistorique(null);
      return toast.show(r.message);
    }
    setHistorique({ id, entrees: r.corps.historique });
  };

  // Toute action recharge la liste et les compteurs
  const agir = async (c: Ligne, action: "approuver" | "refuser" | "masquer") => {
    let motif: string | undefined;
    if (action !== "approuver") {
      const saisi = window.prompt(action === "refuser" ? "Motif du rejet (3 caractères minimum) :" : "Motif du masquage (3 caractères minimum) :");
      if (saisi === null) return;
      if (saisi.trim().length < 3) return toast.show("Motif obligatoire (3 caractères minimum)");
      motif = saisi.trim();
    }
    setOccupe(c.id);
    const r = await appelAPI(`/api/comments/${c.id}`, { method: "PATCH", corps: { action, motif } }, false);
    setOccupe(null);
    if (!r.ok) return toast.show(r.message);
    toast.show(action === "approuver" ? "Commentaire publié" : action === "refuser" ? "Commentaire rejeté" : "Commentaire masqué");
    await rafraichir();
  };

  const enregistrerModification = async () => {
    if (!enEdition) return;
    if (enEdition.texte.trim().length < 2) return toast.show("Le commentaire ne peut pas être vide");
    setOccupe(enEdition.id);
    const r = await appelAPI(`/api/comments/${enEdition.id}`, { method: "PATCH", corps: { action: "modifier", contenu: enEdition.texte } }, false);
    setOccupe(null);
    if (!r.ok) return toast.show(r.message);
    setEnEdition(null);
    toast.show("Commentaire modifié — le texte d'origine reste consultable");
    await rafraichir();
  };

  const supprimer = async (c: Ligne) => {
    const ok = window.confirm(
      `Supprimer DÉFINITIVEMENT le commentaire de « ${c.auteur} » ?\n\n` +
        "Les réponses à ce commentaire seront supprimées aussi. Une trace reste au journal d'audit. Cette action est irréversible.",
    );
    if (!ok) return;
    const motif = window.prompt("Motif de la suppression (facultatif) :") ?? undefined;
    setOccupe(c.id);
    const r = await appelAPI<{ supprimes: number }>(`/api/comments/${c.id}`, { method: "DELETE", corps: { motif } }, false);
    setOccupe(null);
    if (!r.ok) return toast.show(r.message);
    toast.show(r.corps.supprimes > 1 ? `${r.corps.supprimes} commentaires supprimés (avec les réponses)` : "Commentaire supprimé définitivement");
    await rafraichir();
  };

  const bannir = async (c: Ligne) => {
    const motif = window.prompt(
      `Bannir « ${c.auteur} » ? ${c.visiteur ? "Ce visiteur ne pourra plus commenter depuis cet appareil et cette connexion." : "Ce compte ne pourra plus commenter."}\n\nMotif (3 caractères minimum) :`,
    );
    if (motif === null) return;
    if (motif.trim().length < 3) return toast.show("Motif obligatoire (3 caractères minimum)");
    setOccupe(c.id);
    const r = await appelAPI(`/api/comments/${c.id}/bannir`, { method: "POST", corps: { motif: motif.trim() } }, false);
    setOccupe(null);
    if (!r.ok) return toast.show(r.message);
    toast.show("Auteur banni");
  };

  const lancerRecherche = (e: React.FormEvent) => {
    e.preventDefault();
    setPage(1);
    setQ(recherche.trim());
  };

  const c = donnees?.compteurs ?? {};
  const pages = donnees ? Math.max(1, Math.ceil(donnees.total / PAR_PAGE)) : 1;

  return (
    <div>
      <h1 className="display text-2xl mb-1">Gestion des commentaires</h1>
      <p className="text-muted text-[14px] mb-5">
        Tous les commentaires reçus sur l&apos;ensemble des articles, visiteurs et comptes confondus. Rien n&apos;est
        publié sans validation.
      </p>

      {erreurAcces && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-[14px] mb-4">{erreurAcces}</div>
      )}

      {/* ---- Compteurs ---- */}
      <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 mb-5">
        {ONGLETS.map((o) => (
          <button
            key={o.id}
            onClick={() => { setOnglet(o.id); setPage(1); }}
            aria-pressed={onglet === o.id}
            className={`text-left rounded-lg border px-3 py-2.5 transition ${
              onglet === o.id ? "border-brand bg-white ring-1 ring-brand" : "border-line bg-white hover:border-brand"
            }`}
          >
            <span className="block text-[22px] font-bold leading-none">{c[o.id] ?? "–"}</span>
            <span className="block text-[12px] text-muted mt-1">{o.label}</span>
          </button>
        ))}
      </div>

      {/* ---- Recherche et filtre ---- */}
      <div className="flex flex-wrap gap-2 mb-4">
        <form onSubmit={lancerRecherche} className="flex gap-2 flex-1 min-w-[240px]" role="search">
          <label htmlFor="recherche-commentaires" className="sr-only">Rechercher un auteur ou un texte</label>
          <input
            id="recherche-commentaires"
            type="search"
            value={recherche}
            onChange={(e) => setRecherche(e.target.value)}
            placeholder="Rechercher un auteur ou un mot…"
            maxLength={100}
            className="flex-1 border border-line rounded-lg px-3 py-2 text-[14px] bg-white"
          />
          <button type="submit" className="btn-sm bg-brand-blue text-white text-[13px]">Rechercher</button>
          {q && (
            <button type="button" onClick={() => { setRecherche(""); setQ(""); setPage(1); }} className="btn-sm bg-white border border-line text-[13px]">
              Effacer
            </button>
          )}
        </form>
        <label htmlFor="filtre-article" className="sr-only">Filtrer par article</label>
        <select
          id="filtre-article"
          value={article}
          onChange={(e) => { setArticle(e.target.value); setPage(1); }}
          className="border border-line rounded-lg px-3 py-2 text-[14px] bg-white max-w-full sm:max-w-[320px]"
        >
          <option value="">Tous les articles</option>
          {donnees?.articles.map((a) => (
            <option key={a.slug} value={a.slug}>
              {a.titre.length > 60 ? `${a.titre.slice(0, 60)}…` : a.titre} ({a.n})
            </option>
          ))}
        </select>
      </div>

      {donnees && (
        <p className="text-[13px] text-muted mb-3">
          {donnees.total} commentaire{donnees.total > 1 ? "s" : ""}
          {q ? ` pour « ${q} »` : ""}
          {article ? " sur l'article choisi" : ""}
        </p>
      )}

      {/* ---- Liste ---- */}
      <div className="space-y-3">
        {!donnees && !erreurAcces && <p className="text-muted text-[14px]">Chargement…</p>}
        {donnees && donnees.commentaires.length === 0 && (
          <div className="bg-white border border-line rounded-lg p-8 text-center text-muted text-[14px]">
            Aucun commentaire dans cette sélection.
          </div>
        )}
        {donnees?.commentaires.map((cm) => (
          <article
            key={cm.id}
            className={`bg-white border rounded-lg p-4 ${cm.statut === "en_attente" ? "border-amber-300" : "border-line"}`}
          >
            <div className="flex flex-wrap items-start justify-between gap-2 mb-2">
              <div className="min-w-0">
                <span className="font-bold text-[14.5px] break-words">{cm.auteur}</span>
                <span className={`ml-2 text-[11px] font-semibold uppercase px-1.5 py-0.5 rounded ${cm.visiteur ? "bg-soft text-muted" : "bg-blue-50 text-brand-blue"}`}>
                  {cm.visiteur ? "Visiteur" : "Compte"}
                </span>
                <span className="block text-[12.5px] text-muted mt-0.5">
                  {formatDate(cm.cree_le)} à {formatHeure(cm.cree_le)}
                  {cm.signalements > 0 && ` · ${cm.signalements} signalement${cm.signalements > 1 ? "s" : ""}`}
                </span>
              </div>
              <span className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${PASTILLE[cm.statut].cls}`}>
                {PASTILLE[cm.statut].libelle}
              </span>
            </div>

            {/* Article concerné, lien direct (nouvel onglet) */}
            <p className="text-[13px] mb-2">
              Article :{" "}
              <a
                href={`/article/${cm.article_slug}#titre-commentaires`}
                target="_blank"
                rel="noopener"
                className="text-brand-blue underline underline-offset-2 hover:text-brand"
              >
                {cm.article_titre}
              </a>
              {cm.article_statut !== "publie" && <span className="text-muted"> (article non publié)</span>}
            </p>

            {enEdition?.id === cm.id ? (
              <div className="mb-3">
                <label htmlFor={`edition-${cm.id}`} className="sr-only">Texte du commentaire</label>
                <textarea
                  id={`edition-${cm.id}`}
                  value={enEdition.texte}
                  onChange={(e) => setEnEdition({ id: cm.id, texte: e.target.value })}
                  rows={4}
                  maxLength={2000}
                  className="w-full border border-line rounded-lg px-3 py-2 text-[14.5px] resize-y"
                />
                <div className="flex gap-2 mt-2">
                  <button onClick={() => void enregistrerModification()} disabled={occupe === cm.id} className="btn-sm bg-brand-blue text-white text-[13px] disabled:opacity-60">
                    Enregistrer
                  </button>
                  <button onClick={() => setEnEdition(null)} className="btn-sm bg-white border border-line text-[13px]">Annuler</button>
                </div>
              </div>
            ) : (
              // Texte brut : React échappe tout HTML (aucune injection possible dans l'administration)
              <p className="text-[15px] whitespace-pre-wrap break-words mb-3">{cm.contenu}</p>
            )}

            {cm.contenu_original && (
              <details className="text-[13px] text-muted mb-3">
                <summary className="cursor-pointer">
                  Modifié par la rédaction{cm.modifie_par ? ` (${cm.modifie_par})` : ""} — voir le texte d&apos;origine
                </summary>
                <p className="whitespace-pre-wrap break-words mt-1.5 bg-soft border border-line rounded px-3 py-2">{cm.contenu_original}</p>
              </details>
            )}
            {cm.motif && (
              <p className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2 mb-3">Motif : {cm.motif}</p>
            )}

            <div className="flex flex-wrap gap-2">
              {cm.statut !== "approuve" && (
                <button disabled={occupe === cm.id} onClick={() => void agir(cm, "approuver")} className="btn-sm bg-green-600 text-white text-[13px] disabled:opacity-60">
                  ✓ Approuver
                </button>
              )}
              {cm.statut !== "refuse" && (
                <button disabled={occupe === cm.id} onClick={() => void agir(cm, "refuser")} className="btn-sm bg-white border border-red-300 text-red-700 text-[13px] disabled:opacity-60">
                  ✗ Rejeter
                </button>
              )}
              {cm.statut === "approuve" && (
                <button disabled={occupe === cm.id} onClick={() => void agir(cm, "masquer")} className="btn-sm bg-white border border-line text-muted text-[13px] disabled:opacity-60">
                  Masquer
                </button>
              )}
              {donnees?.peut_gerer && enEdition?.id !== cm.id && (
                <button onClick={() => setEnEdition({ id: cm.id, texte: cm.contenu })} className="btn-sm bg-white border border-line text-[13px]">
                  ✎ Modifier
                </button>
              )}
              <button disabled={occupe === cm.id} onClick={() => void bannir(cm)} className="btn-sm bg-white border border-line text-muted text-[13px] disabled:opacity-60">
                Bannir l&apos;auteur
              </button>
              {donnees?.peut_gerer && (
                <button disabled={occupe === cm.id} onClick={() => void supprimer(cm)} className="btn-sm bg-white border border-red-400 text-red-700 text-[13px] ml-auto disabled:opacity-60">
                  Supprimer définitivement
                </button>
              )}
              {donnees?.peut_gerer && (
                <button
                  onClick={() => void basculerHistorique(cm.id)}
                  aria-expanded={historique?.id === cm.id}
                  className="btn-sm bg-white border border-line text-muted text-[13px]"
                >
                  Historique
                </button>
              )}
            </div>

            {/* Historique : actions de la rédaction lues dans le journal d'audit */}
            {historique?.id === cm.id && (
              <div className="mt-3 rounded-lg border border-line bg-soft px-3 py-2.5 text-[13px]">
                {historique.entrees === null ? (
                  <p className="text-muted">Chargement de l&apos;historique…</p>
                ) : historique.entrees.length === 0 ? (
                  <p className="text-muted">Aucune action de la rédaction sur ce commentaire pour l&apos;instant.</p>
                ) : (
                  <ol className="space-y-1.5">
                    {historique.entrees.map((e) => (
                      <li key={e.id} className="break-words">
                        <span className="font-semibold">{formatDate(e.cree_le)} à {formatHeure(e.cree_le)}</span>
                        {" · "}
                        {e.acteur}
                        {" : "}
                        {resumeHistorique(e)}
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </article>
        ))}
      </div>

      {/* ---- Pagination ---- */}
      {donnees && pages > 1 && (
        <nav className="flex items-center justify-center gap-3 mt-5" aria-label="Pages de commentaires">
          <button disabled={page <= 1} onClick={() => setPage((p) => p - 1)} className="btn-sm bg-white border border-line text-[13px] disabled:opacity-50">
            ← Précédents
          </button>
          <span className="text-[13px] text-muted">Page {page} / {pages}</span>
          <button disabled={page >= pages} onClick={() => setPage((p) => p + 1)} className="btn-sm bg-white border border-line text-[13px] disabled:opacity-50">
            Suivants →
          </button>
        </nav>
      )}

      <p className="text-[13px] text-muted mt-5 italic">
        Charte de modération : respect de la dignité humaine et de la vie privée (article 4). Tout rejet est motivé ;
        chaque action est inscrite au journal d&apos;audit.
      </p>
    </div>
  );
}
