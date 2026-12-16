import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { articlesParRubrique, rubriqueParSlug } from "@/lib/server/contenu";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";
import RubriqueListe from "./RubriqueListe";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const r = await rubriqueParSlug(slug);
  if (!r) return { title: "Rubrique introuvable" };
  return {
    title: `Articles dans la rubrique : ${r.nom}`,
    description: r.description,
    alternates: { canonical: `/rubrique/${r.slug}` },
  };
}

/**
 * Page rubrique : fil d'Ariane, titre centré (nom de la rubrique en rouge)
 * puis grille paginée de 3 colonnes (1 sur mobile), sans colonne latérale.
 */
export default async function RubriquePage({ params }: Params) {
  const { slug } = await params;
  const rubrique = await rubriqueParSlug(slug);
  if (!rubrique) notFound();
  const articles = await articlesParRubrique(slug);

  return (
    <div className="max-w-[1180px] mx-auto px-4 pt-5 pb-12">
      <FilAriane className="mb-6" maillons={[{ libelle: rubrique.nom }]} />
      <Reveal>
        <h1 className="display text-center text-[clamp(1.5rem,3vw,2.1rem)] mb-8">
          Articles dans la rubrique : <span className="text-brand">{rubrique.nom}</span>
        </h1>
      </Reveal>

      {articles.length === 0 ? (
        <div className="bg-soft border border-line rounded-lg p-12 text-center max-w-[600px] mx-auto">
          <p className="text-4xl mb-3" aria-hidden="true">📭</p>
          <p className="font-semibold">Aucun article publié dans cette rubrique pour le moment.</p>
          <p className="text-muted text-sm mt-1">Revenez prochainement — la rédaction travaille.</p>
        </div>
      ) : (
        <RubriqueListe articles={articles} />
      )}
    </div>
  );
}
