import type { Metadata } from "next";
import Link from "next/link";
import Reveal from "@/components/Reveal";
import FormDemo from "@/components/FormDemo";
import FilAriane from "@/components/FilAriane";

export const metadata: Metadata = { title: "Contact", description: "Contacter la rédaction de DESTINÉES30.NET." };

export default function ContactPage() {
  return (
    <div className="max-w-[820px] mx-auto px-4 pt-8 pb-12">
      <FilAriane className="mb-5" maillons={[{ libelle: "Contact" }]} />
      <Reveal>
        <nav className="text-[13px] text-muted mb-2" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-brand">Accueil</Link> / Contact
        </nav>
        <h1 className="display text-3xl max-md:text-2xl mb-2">Contacter la rédaction</h1>
        <div className="border-b-2 border-brand mb-6 pb-4" />

        <div className="grid sm:grid-cols-2 gap-4 mb-7">
          <div className="border border-line rounded-lg p-4">
            <p className="text-[12.5px] uppercase tracking-wide text-muted font-semibold mb-1">Siège</p>
            <p className="font-semibold text-[15.5px]">Bandundu, province du Kwilu — RDC</p>
          </div>
          <div className="border border-line rounded-lg p-4">
            <p className="text-[12.5px] uppercase tracking-wide text-muted font-semibold mb-1">Directeur général</p>
            <p className="font-semibold text-[15.5px]">MAKWALA MULEFU Déogratias</p>
            {/* Numéro personnel retiré (16/12/2026) : le formulaire ci-dessous est le canal officiel */}
            <p className="text-[14.5px] text-muted">Par le formulaire ci-dessous</p>
          </div>
        </div>

        <FormDemo
          titre="Écrivez-nous"
          intro="Questions, suggestions, partenariats : la rédaction vous répond dans les meilleurs délais."
          bouton="Envoyer le message"
          succes="Message envoyé — la rédaction reviendra vers vous rapidement."
          endpoint="/api/contact"
          variante="contact"
          champs={[
            { name: "nom", label: "Nom complet", required: true },
            { name: "email", label: "Adresse e-mail", type: "email", required: true },
            { name: "sujet", label: "Sujet", required: true, full: true },
            { name: "message", label: "Message", type: "textarea", required: true, full: true },
          ]}
        />
      </Reveal>
    </div>
  );
}
