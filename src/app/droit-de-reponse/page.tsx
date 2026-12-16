import type { Metadata } from "next";
import Link from "next/link";
import Reveal from "@/components/Reveal";
import FormDemo from "@/components/FormDemo";
import FilAriane from "@/components/FilAriane";

export const metadata: Metadata = {
  title: "Droit de réponse",
  description: "Exercer son droit de réponse ou demander une rectification — DESTINÉES30.NET (charte, article 4).",
};

export default function DroitDeReponsePage() {
  return (
    <div className="max-w-[820px] mx-auto px-4 pt-8 pb-12">
      <FilAriane className="mb-5" maillons={[{ libelle: "Droit de réponse" }]} />
      <Reveal>
        <nav className="text-[13px] text-muted mb-2" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-brand">Accueil</Link> / Droit de réponse
        </nav>
        <h1 className="display text-3xl max-md:text-2xl mb-2">Droit de réponse &amp; rectification</h1>
        <div className="border-b-2 border-brand mb-6 pb-4" />

        <div className="bg-soft border-l-4 border-brand rounded-r-lg p-5 mb-7 text-[15.5px] leading-relaxed">
          <p className="font-bold mb-2">Article 4 de notre charte — Principes éditoriaux</p>
          <p className="italic">
            « Le média s'engage à promouvoir une information vérifiée, responsable et équilibrée. Il
            veille à distinguer les faits des commentaires et opinions, à respecter la dignité humaine,
            la vie privée, <strong>le droit de réponse et de rectification</strong>, ainsi que les règles
            professionnelles et légales applicables au journalisme. »
          </p>
        </div>

        <div className="space-y-4 text-[15.5px] mb-7">
          <h2 className="display text-lg">Comment ça marche ?</h2>
          <ol className="list-decimal pl-6 space-y-1.5">
            <li>Vous soumettez votre demande via le formulaire ci-dessous.</li>
            <li>La direction examine la demande sous 72 heures.</li>
            <li>Si la demande est fondée, l&apos;article est rectifié et la mention « rectifié » apparaît.</li>
            <li>Le droit de réponse est publié à la suite de l&apos;article concerné.</li>
          </ol>
        </div>

        <FormDemo
          titre="Déposer une demande"
          intro="Toute demande est enregistrée au journal d'audit et traitée conformément à la charte éditoriale."
          bouton="Soumettre la demande"
          succes="Demande enregistrée — la direction l'examine sous 72 heures."
          endpoint="/api/droit-de-reponse"
          variante="droit-reponse"
          champs={[
            { name: "demandeur", label: "Nom du demandeur", required: true },
            { name: "organisation", label: "Organisation (facultatif)" },
            { name: "email", label: "Adresse e-mail", type: "email", required: true },
            { name: "telephone", label: "Téléphone", type: "tel" },
            { name: "article", label: "Article concerné (titre ou lien)", required: true, full: true },
            { name: "texte", label: "Texte de votre demande / droit de réponse", type: "textarea", required: true, full: true },
          ]}
        />
      </Reveal>
    </div>
  );
}
