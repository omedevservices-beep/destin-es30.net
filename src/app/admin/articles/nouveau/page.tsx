"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useToast } from "@/components/Toast";
import { appelAPI } from "@/lib/client-api";
import type { Rubrique } from "@/lib/types";
// Conversion zone de texte → contenu stocké : module partagé (citations « > … » comprises)
import { versDoc } from "@/lib/corps-article";

const champ = "w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition bg-white";
const label = "mb-1.5 block text-[13.5px] font-semibold";

/** Création de brouillon avec les champs rédactionnels de base du cahier. */
export default function NouvelArticlePage() {
  const router = useRouter();
  const toast = useToast();
  const [titre, setTitre] = useState("");
  const [chapo, setChapo] = useState("");
  const [contenu, setContenu] = useState("");
  const [rubrique, setRubrique] = useState("");
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [type, setType] = useState<"fait" | "opinion" | "analyse">("fait");
  const [urgence, setUrgence] = useState(false);
  const [chargementRubriques, setChargementRubriques] = useState(true);
  const [erreurRubriques, setErreurRubriques] = useState("");
  const [enCours, setEnCours] = useState(false);

  useEffect(() => {
    let actif = true;
    fetch("/api/rubriques")
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d?.erreur || "Impossible de charger les rubriques");
        return d as { rubriques?: Rubrique[] };
      })
      .then((d) => {
        if (!actif) return;
        const liste = d.rubriques ?? [];
        setRubriques(liste);
        setRubrique(liste[0]?.slug ?? "");
        if (!liste.length) setErreurRubriques("Aucune rubrique active n’est disponible.");
      })
      .catch((e: unknown) => {
        if (actif) setErreurRubriques(e instanceof Error ? e.message : "Impossible de charger les rubriques");
      })
      .finally(() => { if (actif) setChargementRubriques(false); });
    return () => { actif = false; };
  }, []);

  const creer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (titre.trim().length < 3) return toast.show("Le titre doit contenir au moins 3 caractères");
    if (chapo.trim().length < 10) return toast.show("Le chapô doit contenir au moins 10 caractères");
    if (!rubrique) return toast.show("Choisissez une rubrique disponible");
    setEnCours(true);
    try {
      const r = await appelAPI<{ article: { slug: string } }>("/api/articles", {
        method: "POST",
        corps: {
          titre: titre.trim(), chapo: chapo.trim(), contenu: versDoc(contenu),
          rubrique, type, urgent: urgence,
        },
      }, false);
      if (!r.ok) return toast.show(r.message);
      toast.show("Brouillon créé — complétez ses médias et détails dans l’éditeur");
      router.push(`/admin/articles/${r.corps.article.slug}`);
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="max-w-[820px]">
      <h1 className="display text-2xl mb-1">Nouvel article</h1>
      <p className="text-muted text-[14px] mb-5">Créez un brouillon avec ses éléments rédactionnels. L’image, la légende, le crédit et le référencement se complètent dans l’éditeur suivant.</p>
      <form onSubmit={creer} className="bg-white border border-line rounded-lg p-5 sm:p-6 space-y-5">
        <div>
          <label htmlFor="titre" className={label}>Titre de l’article *</label>
          <input id="titre" required minLength={3} maxLength={200} value={titre} onChange={(e) => setTitre(e.target.value)} className={champ} placeholder="Titre précis et informatif" autoFocus />
        </div>
        <div>
          <label htmlFor="chapo" className={label}>Chapô *</label>
          <textarea id="chapo" required minLength={10} maxLength={500} rows={3} value={chapo} onChange={(e) => setChapo(e.target.value)} className={champ} placeholder="Résumé qui présente l’information essentielle (10 à 500 caractères)" />
          <p className="mt-1 text-right text-[11px] text-muted">{chapo.length}/500</p>
        </div>
        <div className="grid sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="rubrique" className={label}>Rubrique *</label>
            <select id="rubrique" required value={rubrique} onChange={(e) => setRubrique(e.target.value)} disabled={chargementRubriques || !rubriques.length} className={champ}>
              <option value="">{chargementRubriques ? "Chargement des rubriques…" : "Sélectionner une rubrique"}</option>
              {rubriques.map((r) => <option key={r.slug} value={r.slug}>{r.nom}</option>)}
            </select>
            {erreurRubriques && <p role="alert" className="mt-1 text-xs text-red-700">{erreurRubriques}</p>}
          </div>
          <div>
            <label htmlFor="type" className={label}>Nature éditoriale *</label>
            <select id="type" value={type} onChange={(e) => setType(e.target.value as typeof type)} className={champ}>
              <option value="fait">Fait — information</option>
              <option value="opinion">Opinion</option>
              <option value="analyse">Analyse</option>
            </select>
          </div>
        </div>
        <div>
          <label htmlFor="contenu" className={label}>Corps de l’article</label>
          <textarea id="contenu" rows={10} value={contenu} onChange={(e) => setContenu(e.target.value)} className={`${champ} leading-6`} placeholder="Rédigez le texte. Séparez les paragraphes par une ligne vide. Vous pourrez poursuivre et mettre en forme dans l’éditeur." />
          <p className="mt-1 text-xs text-muted">Citation encadrée : paragraphe dont chaque ligne commence par « &gt; » (dernière ligne facultative « &gt; — Nom, fonction »). Le bouton « Insérer une citation » et les photos 2 à 4 sont dans l’éditeur, après la création du brouillon.</p>
          <p className="mt-1 text-xs text-muted">Distinguez clairement les faits des commentaires et opinions. Vérifiez les informations et respectez la dignité, la vie privée et le droit de réponse.</p>
        </div>
        <label className="flex items-start gap-2.5 rounded-lg border border-line p-3 text-sm">
          <input type="checkbox" checked={urgence} onChange={(e) => setUrgence(e.target.checked)} className="mt-0.5 accent-brand" />
          <span><strong>Signaler comme urgent</strong><span className="block text-xs text-muted">À utiliser uniquement pour une information nécessitant une attention immédiate.</span></span>
        </label>
        <div className="flex flex-wrap gap-3 border-t border-line pt-4">
          <button type="submit" disabled={enCours || chargementRubriques || !rubrique} className="btn-sm bg-brand text-white font-bold px-5 py-2.5 disabled:opacity-60">
            {enCours ? "Création…" : "Créer le brouillon →"}
          </button>
          <Link href="/admin/articles" className="btn-sm bg-white border-line text-ink px-5 py-2.5">Annuler</Link>
        </div>
        <p className="text-xs text-muted">La création enregistre un brouillon, sans publication. Pour publier, le brouillon doit suivre le circuit de relecture et les rôles actuels.</p>
      </form>
    </div>
  );
}
