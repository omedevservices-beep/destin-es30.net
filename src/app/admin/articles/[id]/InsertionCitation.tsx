"use client";

import { useState } from "react";
import { texteCitation } from "@/lib/corps-article";

/**
 * Petit formulaire « Insérer une citation » de l'éditeur : texte exact de la
 * déclaration, nom et fonction de la personne citée (facultatifs). La
 * citation est insérée À L'ENDROIT DU CURSEUR dans le corps de l'article
 * (ou à la fin si le curseur n'est pas dans la zone de texte).
 */
export default function InsertionCitation({
  inserer,
  champ,
}: {
  /** Insère un bloc (séparé par des lignes vides) à la position du curseur */
  inserer: (bloc: string) => void;
  champ: string;
}) {
  const [ouvert, setOuvert] = useState(false);
  const [texte, setTexte] = useState("");
  const [auteur, setAuteur] = useState("");
  const [fonction, setFonction] = useState("");
  const [erreur, setErreur] = useState("");

  const valider = () => {
    if (texte.trim().length < 3) return setErreur("Saisissez le texte exact de la déclaration (3 caractères minimum).");
    inserer(texteCitation(texte, auteur, fonction));
    setTexte("");
    setAuteur("");
    setFonction("");
    setErreur("");
    setOuvert(false);
  };

  if (!ouvert) {
    return (
      <button
        type="button"
        onClick={() => setOuvert(true)}
        className="inline-flex items-center gap-1.5 rounded-lg border border-brand px-3 py-1.5 text-[12.5px] font-semibold text-brand hover:bg-red-50"
      >
        <span aria-hidden="true" className="font-display text-[16px] leading-none">“</span> Insérer une citation
      </button>
    );
  }

  return (
    <div className="rounded-lg border border-line bg-[#f8f9fb] p-3 space-y-2" role="group" aria-label="Insérer une citation">
      <p className="text-[12.5px] text-muted">
        Placez d’abord le curseur dans le corps de l’article, juste après la phrase d’introduction (par exemple « Le responsable a déclaré : »).
      </p>
      <div>
        <label htmlFor="citation-texte" className="block text-[12.5px] font-semibold mb-1">Texte exact de la déclaration *</label>
        <textarea id="citation-texte" rows={3} maxLength={2000} value={texte} onChange={(e) => setTexte(e.target.value)} className={champ} placeholder="Nous allons poursuivre les efforts…" />
      </div>
      <div className="grid sm:grid-cols-2 gap-2">
        <div>
          <label htmlFor="citation-auteur" className="block text-[12.5px] font-semibold mb-1">Nom de la personne citée</label>
          <input id="citation-auteur" maxLength={160} value={auteur} onChange={(e) => setAuteur(e.target.value)} className={champ} placeholder="Ex. Jean Mbala" />
        </div>
        <div>
          <label htmlFor="citation-fonction" className="block text-[12.5px] font-semibold mb-1">Fonction ou qualité</label>
          <input id="citation-fonction" maxLength={200} value={fonction} onChange={(e) => setFonction(e.target.value)} className={champ} placeholder="Ex. gouverneur du Kwilu" />
        </div>
      </div>
      {erreur && <p role="alert" className="text-[12.5px] text-red-700">{erreur}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={valider} className="rounded-lg bg-brand px-3.5 py-2 text-[12.5px] font-bold text-white">
          Insérer à l’emplacement du curseur
        </button>
        <button type="button" onClick={() => { setOuvert(false); setErreur(""); }} className="rounded-lg border border-line bg-white px-3.5 py-2 text-[12.5px] font-semibold">
          Annuler
        </button>
      </div>
    </div>
  );
}
