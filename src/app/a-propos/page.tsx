import type { Metadata } from "next";
import Link from "next/link";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";

export const metadata: Metadata = {
  title: "À propos",
  description: "DESTINÉES30.NET — média d'informations générales en ligne, presse écrite numérique. Bandundu, province du Kwilu, RDC.",
};

export default function AProposPage() {
  return (
    <div className="max-w-[820px] mx-auto px-4 pt-8 pb-12">
      <FilAriane className="mb-5" maillons={[{ libelle: "À propos" }]} />
      <Reveal>
        <nav className="text-[13px] text-muted mb-2" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-brand">Accueil</Link> / À propos
        </nav>
        <h1 className="display text-3xl max-md:text-2xl mb-2">À propos de DESTINÉES30.NET</h1>
        <div className="border-b-2 border-brand mb-6 pb-4" />

        <div className="space-y-5 text-[16px] leading-relaxed">
          <p className="font-bold italic text-[17px]">
            DESTINÉES30.NET est un média d&apos;informations générales en ligne — presse écrite
            numérique — édité depuis Bandundu, province du Kwilu, en République démocratique du Congo.
          </p>
          <p>
            Notre mission : offrir une information <strong>vérifiée, responsable et équilibrée</strong> à
            nos lecteurs, en RDC comme dans la diaspora. Notre rayon d&apos;action couvre l&apos;ensemble
            du territoire national ainsi que l&apos;actualité internationale.
          </p>
          <p>
            Fondé et dirigé par <strong>MAKWALA MULEFU Déogratias</strong>, Directeur général, le média
            couvre quatorze grands domaines : actualité nationale et internationale, politique, économie,
            société, éducation, santé, culture, sport, environnement, agriculture, justice, droits
            humains et initiatives de développement.
          </p>

          <div className="bg-soft border border-line rounded-lg p-5">
            <h2 className="display text-lg mb-3">Nos engagements</h2>
            <ul className="space-y-2 list-disc pl-5 text-[15.5px]">
              <li>Distinguer toujours les faits des commentaires et des opinions (article 4 de notre charte) ;</li>
              <li>Respecter la dignité humaine et la vie privée ;</li>
              <li>Assurer le droit de réponse et de rectification ;</li>
              <li>Appliquer les règles professionnelles et légales du journalisme ;</li>
              <li>Traçabilité de nos publications : journal d&apos;audit et responsabilités assumées (article 5).</li>
            </ul>
          </div>

          <div className="grid sm:grid-cols-2 gap-4">
            <div className="border border-line rounded-lg p-4">
              <p className="text-[12.5px] uppercase tracking-wide text-muted font-semibold">Siège social</p>
              <p className="font-semibold">Bandundu, province du Kwilu — RDC</p>
            </div>
            <div className="border border-line rounded-lg p-4">
              <p className="text-[12.5px] uppercase tracking-wide text-muted font-semibold">Directeur général</p>
              <p className="font-semibold">MAKWALA MULEFU Déogratias</p>
              {/* Numéro personnel retiré (16/12/2026) : contact via le formulaire */}
              <p className="text-[14px] text-muted">Joignable par le <Link href="/contact" className="text-brand-blue underline underline-offset-2 hover:text-brand">formulaire de contact</Link></p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Link href="/charte" className="btn-sm bg-brand text-white font-bold">
              Lire notre charte éditoriale
            </Link>
            <Link href="/contact" className="btn-sm bg-white border-line text-ink">
              Contacter la rédaction
            </Link>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
