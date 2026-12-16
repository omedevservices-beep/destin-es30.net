"use client";

// =====================================================================
// Section commentaires d'un article — OUVERTE À TOUS (16/12/2026).
//  · lecture : commentaires approuvés, servis par le serveur ;
//  · dépôt : visiteur (nom ou pseudonyme) ou compte connecté (nom du
//    profil), via POST /api/comments ;
//  · tout commentaire est relu par la rédaction avant publication ;
//  · sécurité : le texte est affiché comme du texte (React échappe tout
//    HTML : aucun script ni lien piégé ne peut s'exécuter), un champ
//    invisible piège les robots, un jeton signé prouve que le formulaire
//    vient bien de cette page.
// =====================================================================
import { useEffect, useState } from "react";
import Link from "next/link";
import type { Commentaire } from "@/lib/types";
import { formatDate, formatHeure } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import { appelAPI, getSession } from "@/lib/client-api";

const CLE_PSEUDO = "d30:pseudo-commentaire"; // pseudonyme mémorisé sur cet appareil
const MAX = 2000;

export default function ArticleComments({
  slug,
  initiaux,
  jeton,
  t,
}: {
  slug: string;
  initiaux: Commentaire[];
  jeton: string | null;
  t: number | null;
}) {
  const [liste, setListe] = useState<Commentaire[]>(initiaux);
  const [nomCompte, setNomCompte] = useState<string | null>(null);
  const [nom, setNom] = useState("");
  const [texte, setTexte] = useState("");
  const [piege, setPiege] = useState(""); // champ invisible : rempli seulement par un robot
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setNomCompte(getSession()?.nom_complet ?? null);
    try {
      setNom(localStorage.getItem(CLE_PSEUDO) ?? "");
    } catch { /* stockage indisponible */ }
  }, []);

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault();
    const contenu = texte.trim();
    const pseudo = nom.trim();
    if (!nomCompte && pseudo.length < 2) return toast.show("Indiquez votre nom ou un pseudonyme");
    if (contenu.length < 2) return toast.show("Écrivez votre commentaire");
    setEnvoi(true);
    const r = await appelAPI<{ commentaire: { id: string } }>(
      "/api/comments",
      {
        method: "POST",
        corps: {
          article: slug,
          contenu,
          ...(nomCompte ? {} : { nom: pseudo }),
          site: piege,
          ...(jeton && t ? { jeton, t } : {}),
        },
      },
      false,
    );
    setEnvoi(false);
    if (!r.ok) return toast.show(r.message);
    try {
      if (!nomCompte) localStorage.setItem(CLE_PSEUDO, pseudo);
    } catch { /* sans effet */ }
    setTexte("");
    toast.show("Merci ! Votre commentaire sera publié après relecture par la rédaction.");
    // Visible seulement pour son auteur, sur cet écran, en attendant la validation
    setListe((l) => [
      ...l,
      {
        id: r.corps.commentaire.id,
        article_slug: slug,
        auteur: nomCompte ?? pseudo,
        contenu,
        statut: "en_attente",
        cree_le: new Date().toISOString(),
      },
    ]);
  };

  const approuves = liste.filter((c) => c.statut === "approuve");
  const miens = liste.filter((c) => c.statut === "en_attente");

  return (
    <section className="mt-0 lg:mt-10 pt-6 border-t border-line" aria-labelledby="titre-commentaires">
      <h2 id="titre-commentaires" className="display text-lg uppercase mb-4 flex items-center gap-2">
        💬 Commentaires <span className="text-brand">({approuves.length})</span>
      </h2>

      <div className="space-y-5 mb-8">
        {[...approuves, ...miens].map((c) => (
          <article
            key={c.id}
            className={`bg-soft border rounded-lg p-4 ${
              c.statut === "en_attente" ? "border-amber-300 bg-amber-50/50" : "border-line"
            }`}
          >
            <div className="flex justify-between items-center gap-3 mb-1.5">
              <span className="font-bold text-[14.5px] break-words min-w-0">{c.auteur}</span>
              <time dateTime={c.cree_le} className="text-[12px] text-muted shrink-0">
                {formatDate(c.cree_le)} · {formatHeure(c.cree_le)}
              </time>
            </div>
            {/* Texte brut : React échappe le HTML, les liens ne sont pas cliquables */}
            <p className="text-[15px] whitespace-pre-wrap break-words">{c.contenu}</p>
            {c.statut === "en_attente" && (
              <p className="text-[12px] text-amber-800 mt-2 italic">
                ⏳ En attente de relecture — visible par vous seul pour l&apos;instant
              </p>
            )}
          </article>
        ))}
        {approuves.length === 0 && miens.length === 0 && (
          <p className="text-muted text-[14.5px] italic">Aucun commentaire pour le moment. Soyez le premier à réagir.</p>
        )}
      </div>

      {/* Formulaire toujours visible : aucune inscription n'est exigée */}
      <form onSubmit={envoyer} className="bg-soft border border-line rounded-lg p-5" noValidate>
        <h3 className="font-bold text-[15.5px] mb-1">Réagir à cet article</h3>
        {nomCompte ? (
          <p className="text-[13px] text-muted mb-3">
            Vous commentez en tant que <strong>{nomCompte}</strong>.
          </p>
        ) : (
          <p className="text-[13px] text-muted mb-3">
            Pas besoin de compte : indiquez simplement votre nom ou un pseudonyme.
          </p>
        )}

        {!nomCompte && (
          <div className="mb-3">
            <label htmlFor="commentaire-nom" className="block text-[13px] font-semibold mb-1">
              Nom ou pseudonyme <span className="text-brand" aria-hidden>*</span>
            </label>
            <input
              id="commentaire-nom"
              type="text"
              value={nom}
              onChange={(e) => setNom(e.target.value)}
              maxLength={60}
              autoComplete="nickname"
              required
              className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand transition bg-white"
            />
          </div>
        )}

        {/* Piège à robots : hors écran, ignoré par les lecteurs d'écran et le clavier */}
        <div className="absolute -left-[9999px] w-px h-px overflow-hidden" aria-hidden="true">
          <label htmlFor="commentaire-site">Ne pas remplir</label>
          <input
            id="commentaire-site"
            type="text"
            tabIndex={-1}
            autoComplete="off"
            value={piege}
            onChange={(e) => setPiege(e.target.value)}
          />
        </div>

        <label htmlFor="commentaire-texte" className="block text-[13px] font-semibold mb-1">
          Votre commentaire <span className="text-brand" aria-hidden>*</span>
        </label>
        <textarea
          id="commentaire-texte"
          value={texte}
          onChange={(e) => setTexte(e.target.value)}
          placeholder="Partagez votre réaction, dans le respect de chacun…"
          rows={4}
          maxLength={MAX}
          required
          aria-describedby="commentaire-aide"
          className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand transition resize-y bg-white"
        />
        <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
          {/* Hauteur minimale 44 px : cible confortable au doigt (téléphone, tablette) */}
          <button type="submit" disabled={envoi} className="btn-sm min-h-[44px] px-5 bg-brand text-white font-bold disabled:opacity-60">
            {envoi ? "Envoi…" : "Envoyer le commentaire"}
          </button>
          <span className="text-[12px] text-muted" aria-live="polite">
            {texte.length}/{MAX}
          </span>
        </div>
        <p id="commentaire-aide" className="text-[12px] text-muted mt-2.5">
          Chaque commentaire est relu par la rédaction avant publication (charte éditoriale, article 4).
          Deux liens au maximum.{" "}
          {!nomCompte && (
            <>
              Vous avez un compte ?{" "}
              <Link href={`/connexion?redirect=/article/${slug}`} className="underline text-brand-blue">
                Connectez-vous
              </Link>
              .
            </>
          )}
        </p>
      </form>
    </section>
  );
}
