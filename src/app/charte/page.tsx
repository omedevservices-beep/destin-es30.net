import type { Metadata } from "next";
import Link from "next/link";
import Reveal from "@/components/Reveal";
import FilAriane from "@/components/FilAriane";

export const metadata: Metadata = {
  title: "Charte éditoriale — Cahier de décharge et de responsabilité",
  description:
    "Cahier de décharge et de responsabilité de DESTINÉES30.NET — création et exploitation d'un média de presse écrite en ligne.",
};

const ARTICLES = [
  {
    n: 1,
    titre: "OBJET",
    texte:
      "Le présent cahier a pour objet de formaliser les responsabilités administratives, organisationnelles et éditoriales liées à la création et au fonctionnement du média DESTINÉES30.NET. Il constitue un document interne de référence pour l'organisation de ses activités.",
  },
  {
    n: 2,
    titre: "DOMAINES DE COUVERTURE",
    texte:
      "DESTINÉES30.NET est un média d'informations générales ayant vocation à couvrir notamment l'actualité nationale et internationale, la politique, l'économie, la société, l'éducation, la santé, la culture, le sport, l'environnement, l'agriculture, la justice, les droits humains et les initiatives de développement.",
  },
  {
    n: 3,
    titre: "RESPONSABILITÉS DU DIRECTEUR GÉNÉRAL",
    texte:
      "Le Directeur général assure la direction administrative et organisationnelle du média, coordonne ses activités, représente l'entreprise auprès des institutions et partenaires, supervise la gestion des ressources et veille au respect des lois et règlements applicables.",
  },
  {
    n: 4,
    titre: "PRINCIPES ÉDITORIAUX",
    texte:
      "Le média s'engage à promouvoir une information vérifiée, responsable et équilibrée. Il veille à distinguer les faits des commentaires et opinions, à respecter la dignité humaine, la vie privée, le droit de réponse et de rectification, ainsi que les règles professionnelles et légales applicables au journalisme.",
  },
  {
    n: 5,
    titre: "RESPONSABILITÉ",
    texte:
      "Le Directeur général assume les responsabilités relevant de ses fonctions dans les limites des textes en vigueur. Les responsabilités relatives aux contenus publiés sont déterminées selon les fonctions effectivement exercées par les intervenants et conformément à la législation applicable. Le présent document ne constitue pas une exonération générale de responsabilité civile, pénale ou professionnelle.",
  },
  {
    n: 6,
    titre: "SIÈGE ET RAYON D'ACTION",
    texte:
      "Le siège professionnel du média est établi à Bandundu, dans la province du Kwilu. Ses activités peuvent couvrir l'ensemble du territoire national ainsi que l'actualité internationale.",
  },
  {
    n: 7,
    titre: "DISPOSITIONS FINALES",
    texte:
      "Le présent cahier entre en vigueur à compter de sa signature. Il peut être complété ou actualisé en fonction de l'évolution de l'organisation du média et des exigences légales.",
  },
];

export default function ChartePage() {
  return (
    <div className="max-w-[860px] mx-auto px-4 pt-8 pb-12">
      <FilAriane className="mb-5" maillons={[{ libelle: "Charte éditoriale" }]} />
      <Reveal>
        {/* Bandeau officiel */}
        <div className="text-center mb-6">
          <p className="display text-[15px] tracking-wide">RÉPUBLIQUE DÉMOCRATIQUE DU CONGO</p>
          <div className="border-y-2 border-brand-blue my-3 py-2.5">
            <h1 className="display text-xl max-md:text-lg text-white bg-brand-blue py-2 px-3">
              CAHIER DE DÉCHARGE ET DE RESPONSABILITÉ
            </h1>
          </div>
          <p className="font-bold text-[14px] uppercase tracking-wide">
            Création et exploitation d&apos;un média de presse écrite en ligne
          </p>
          <p className="display text-3xl text-brand-blue mt-2">DESTINÉES30.NET</p>
        </div>

        <nav className="text-[13px] text-muted mb-4 text-center" aria-label="Fil d'Ariane">
          <Link href="/" className="hover:text-brand">Accueil</Link> / Charte éditoriale
        </nav>

        {/* Identification */}
        <div className="bg-soft border border-line rounded-lg p-5 mb-7">
          <h2 className="display text-[14px] uppercase tracking-wide bg-brand-blue text-white inline-block px-3 py-1.5 mb-4">
            Identification du média et du responsable
          </h2>
          <ul className="space-y-1.5 text-[15.5px]">
            <li><strong>Dénomination :</strong> DESTINÉES30.NET</li>
            <li><strong>Nature :</strong> média d&apos;informations générales en ligne – presse écrite numérique.</li>
            <li><strong>Responsable :</strong> MAKWALA MULEFU Déogratias, Directeur général.</li>
            <li><strong>Contact :</strong> <Link href="/contact" className="text-brand-blue underline underline-offset-2 hover:text-brand">formulaire de contact</Link> de la rédaction.</li>
            <li><strong>Siège social et professionnel :</strong> Bandundu, province du Kwilu, République démocratique du Congo.</li>
          </ul>
        </div>

        {/* Articles 1 à 7 — transcription intégrale */}
        <div className="space-y-5">
          {ARTICLES.map((a) => (
            <section key={a.n} className="border border-line rounded-lg overflow-hidden">
              <h2 className="bg-brand-blue text-white display text-[14.5px] uppercase tracking-wide px-4 py-2.5">
                Article {a.n} : {a.titre}
              </h2>
              <p className="px-5 py-4 text-[15.5px] leading-relaxed bg-white">{a.texte}</p>
            </section>
          ))}
        </div>

        {/* Signature */}
        <div className="mt-8 text-right">
          <p className="italic font-semibold text-[15px]">Fait à Bandundu, le 13 décembre 2026</p>
          <p className="display text-[14px] uppercase mt-4">Le Directeur général</p>
          <p className="font-bold text-[16px] mt-1">MAKWALA MULEFU Déogratias</p>
                    <p className="text-muted text-[13.5px] italic">Signature et cachet</p>
          <div className="inline-flex items-center justify-center mt-3 w-28 h-28 rounded-full border-[3px] border-brand-blue text-brand-blue text-center leading-tight">
            <span className="display text-[9px]">
              DESTINÉES30.NET
              <br />
              <span className="text-[7.5px]">PRESSE ÉCRITE EN LIGNE</span>
              <br />
              <span className="text-[7.5px]">BANDUNDU • KWILU</span>
            </span>
          </div>
        </div>
      </Reveal>
    </div>
  );
}
