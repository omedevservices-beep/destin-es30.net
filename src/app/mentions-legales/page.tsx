import type { Metadata } from "next";
import Link from "next/link";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";

export const metadata: Metadata = {
  title: "Mentions légales",
  description: "Mentions légales de DESTINÉES30.NET — identification du média et du responsable.",
};

export default function MentionsLegalesPage() {
  return (
    <div className="max-w-[820px] mx-auto px-4 pt-8 pb-12">
      <FilAriane className="mb-5" maillons={[{ libelle: "Mentions légales" }]} />
      <Reveal>
        <nav className="text-[13px] text-muted mb-2" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-brand">Accueil</Link> / Mentions légales
        </nav>
        <h1 className="display text-3xl max-md:text-2xl mb-2">Mentions légales</h1>
        <div className="border-b-2 border-brand mb-6 pb-4" />

        <div className="bg-soft border border-line rounded-lg overflow-hidden mb-6">
          <div className="bg-brand-blue text-white px-5 py-3 display text-[15px] uppercase tracking-wide">
            Identification du média et du responsable
          </div>
          <dl className="divide-y divide-line">
            {[
              ["Dénomination", "DESTINÉES30.NET"],
              ["Nature", "Média d'informations générales en ligne — presse écrite numérique"],
              ["Responsable", "MAKWALA MULEFU Déogratias, Directeur général"],
              ["Contact", "Formulaire en ligne, page « Contact » du site"],
              ["Siège social et professionnel", "Bandundu, province du Kwilu, République démocratique du Congo"],
              ["Date de référence", "Fait à Bandundu, le 13 décembre 2026"],
            ].map(([k, v]) => (
              <div key={k} className="grid sm:grid-cols-[240px_1fr] gap-1 px-5 py-3">
                <dt className="font-semibold text-[14.5px] text-brand-blue">{k}</dt>
                <dd className="text-[15px]">{v}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="space-y-4 text-[15.5px] leading-relaxed">
          <h2 className="display text-lg">Éditeur du site</h2>
          <p>
            Le site destinées30.net est édité par DESTINÉES30.NET, média de presse écrite numérique
            dont le siège est établi à Bandundu, province du Kwilu (RDC). Le Directeur de la
            publication est M. MAKWALA MULEFU Déogratias, Directeur général.
          </p>

          <h2 className="display text-lg">Responsabilité (article 5 du cahier de décharge)</h2>
          <p>
            Le Directeur général assume les responsabilités relevant de ses fonctions dans les limites
            des textes en vigueur. Les responsabilités relatives aux contenus publiés sont déterminées
            selon les fonctions effectivement exercées par les intervenants et conformément à la
            législation applicable. Les mentions de ce document ne constituent pas une exonération
            générale de responsabilité civile, pénale ou professionnelle.
          </p>

          <h2 className="display text-lg">Propriété intellectuelle</h2>
          <p>
            L&apos;ensemble des contenus publiés sur destinées30.net (textes, logo, charte graphique)
            est protégé. Toute reproduction intégrale sans autorisation de la rédaction est interdite.
            Les citations courtes sont admises sous réserve de la mention de la source.
          </p>

          <h2 id="donnees-personnelles" className="display text-lg scroll-mt-28">Données personnelles</h2>
          <p>
            Les données collectées (commentaires, abonnements aux notifications, formulaires) sont
            utilisées uniquement pour les finalités annoncées et ne sont jamais cédées à des tiers à
            des fins commerciales. Vous disposez d&apos;un droit d&apos;accès, de rectification et de
            suppression en écrivant à la rédaction.
          </p>

          <h2 className="display text-lg">Liens et contenus tiers</h2>
          <p>
            Les liens hypertextes vers des sites tiers ne sauraient engager la responsabilité de
            DESTINÉES30.NET. Les éventuelles erreurs factuelles font l&apos;objet d&apos;une
            rectification sur demande, conformément à l&apos;article 4 de notre charte.
          </p>

          <div className="flex flex-wrap gap-3 pt-3">
            <Link href="/charte" className="btn-sm bg-brand text-white font-bold">Charte éditoriale</Link>
            <Link href="/droit-de-reponse" className="btn-sm bg-white border-line text-ink">Exercer un droit de réponse</Link>
            <Link href="/contact" className="btn-sm bg-white border-line text-ink">Contact</Link>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
