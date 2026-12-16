"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { Commentaire } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import { appelAPI, getSession } from "@/lib/client-api";

/**
 * Section commentaires — RÉEL : liste approuvée servie par le serveur,
 * dépôt via POST /api/comments (LECTEUR CONNECTÉ UNIQUEMENT : le nom
 * vient du profil, pas d'un champ libre).
 */
export default function ArticleComments({
  slug,
  initiaux,
}: {
  slug: string;
  initiaux: Commentaire[];
}) {
  const [liste, setListe] = useState<Commentaire[]>(initiaux);
  const [connecte, setConnecte] = useState(false);
  const [texte, setTexte] = useState("");
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();

  useEffect(() => {
    setConnecte(getSession() !== null);
  }, []);

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!texte.trim()) {
      toast.show("Écrivez votre commentaire");
      return;
    }
    setEnvoi(true);
    const r = await appelAPI<{ commentaire: { id: string } }>(
      "/api/comments",
      { method: "POST", corps: { article: slug, contenu: texte.trim() } },
      false,
    );
    setEnvoi(false);
    if (!r.ok) {
      if (r.statut === 401) {
        toast.show("Connectez-vous pour commenter");
        setConnecte(false);
      } else {
        toast.show(r.message);
      }
      return;
    }
    setTexte("");
    toast.show("Commentaire envoyé — il sera publié après modération");
    setListe((l) => [
      ...l,
      {
        id: r.corps.commentaire.id,
        article_slug: slug,
        auteur: getSession()?.nom_complet ?? "Vous",
        contenu: texte.trim(),
        statut: "en_attente",
        cree_le: new Date().toISOString(),
      },
    ]);
  };

  const approuves = liste.filter((c) => c.statut === "approuve");
  const miens = liste.filter((c) => c.statut === "en_attente");

  // Mobile : marge réduite, les commentaires suivent directement la colonne latérale.
  return (
    <section className="mt-0 lg:mt-10 pt-6 border-t border-line">
      <h2 className="display text-lg uppercase mb-4 flex items-center gap-2">
        💬 Commentaires <span className="text-brand">({approuves.length})</span>
      </h2>

      <div className="space-y-5 mb-8">
        {[...approuves, ...miens].map((c) => (
          <div
            key={c.id}
            className={`bg-soft border rounded-lg p-4 ${
              c.statut === "en_attente" ? "border-amber-300 bg-amber-50/50" : "border-line"
            }`}
          >
            <div className="flex justify-between items-center gap-3 mb-1.5">
              <span className="font-bold text-[14.5px]">{c.auteur}</span>
              <span className="text-[12px] text-muted">{formatDate(c.cree_le)}</span>
            </div>
            <p className="text-[15px]">{c.contenu}</p>
            {c.statut === "en_attente" && (
              <p className="text-[12px] text-amber-700 mt-2 italic">⏳ En attente de modération</p>
            )}
          </div>
        ))}
        {approuves.length === 0 && miens.length === 0 && (
          <p className="text-muted text-[14.5px] italic">Aucun commentaire publié pour le moment.</p>
        )}
      </div>

      {connecte ? (
        <form onSubmit={envoyer} className="bg-soft border border-line rounded-lg p-5">
          <h3 className="font-bold text-[15.5px] mb-1">Laisser un commentaire</h3>
          <p className="text-[13px] text-muted mb-3">
            Publié en tant que <strong>{getSession()?.nom_complet}</strong> —{" "}
            <button type="button" onClick={() => { /* la session reste valable */ }} className="underline text-brand">
              votre profil
            </button>
            .
          </p>
          <textarea
            value={texte}
            onChange={(e) => setTexte(e.target.value)}
            placeholder="Votre commentaire… (respectez la charte de modération)"
            rows={4}
            className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mb-3 outline-none focus:border-brand transition resize-y"
          />
          <button type="submit" disabled={envoi} className="btn-sm bg-brand text-white font-bold disabled:opacity-60">
            {envoi ? "Envoi…" : "Envoyer le commentaire"}
          </button>
          <p className="text-[12px] text-muted mt-2.5">
            Les commentaires sont soumis à modération — charte éditoriale, article 4 du cahier de décharge.
          </p>
        </form>
      ) : (
        <div className="bg-soft border border-line rounded-lg p-5 text-center">
          <p className="text-[15px] mb-3">
            Vous devez être <strong>connecté</strong> pour déposer un commentaire (lecteur
            enregistré).
          </p>
          <div className="flex gap-3 justify-center">
            <Link
              href={`/connexion?redirect=/article/${slug}`}
              className="btn-sm bg-brand text-white font-bold"
            >
              Se connecter
            </Link>
            <Link
              href={`/connexion?mode=inscription&redirect=/article/${slug}`}
              className="btn-sm bg-white border border-line font-bold"
            >
              Créer un compte
            </Link>
          </div>
        </div>
      )}
    </section>
  );
}
