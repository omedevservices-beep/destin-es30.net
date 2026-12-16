"use client";

// =====================================================================
// Messagerie de la direction (DG + rédacteur en chef).
// Canal de contact professionnel du média : remplace le numéro personnel
// retiré des pages publiques (16/12/2026).
//  · onglet « Messages » : formulaire « Contacter la rédaction » ;
//  · onglet « Droit de réponse » : demandes reçues par le formulaire
//    légal, avec leur traitement (en cours, traitée, publiée, rejetée).
// Toutes les données viennent de l'API (RLS est_direction en base).
// =====================================================================
import { useCallback, useEffect, useState } from "react";
import { appelAPI } from "@/lib/client-api";
import { formatDate, formatHeure } from "@/lib/utils";
import { useToast } from "@/components/Toast";

type Message = {
  id: string;
  nom: string;
  email: string;
  sujet: string;
  message: string;
  lu: boolean;
  cree_le: string;
};

type Demande = {
  id: string;
  demandeur_nom: string;
  organisation: string | null;
  contact: string;
  texte_demande: string;
  statut: "recue" | "en_cours" | "traitee" | "publiee" | "rejettee";
  reponse_publiee: string | null;
  motif_rejet: string | null;
  cree_le: string;
};

const STATUT_DEMANDE: Record<Demande["statut"], { libelle: string; cls: string }> = {
  recue: { libelle: "Reçue", cls: "bg-amber-100 text-amber-800" },
  en_cours: { libelle: "En cours", cls: "bg-blue-100 text-blue-800" },
  traitee: { libelle: "Traitée", cls: "bg-green-100 text-green-800" },
  publiee: { libelle: "Publiée", cls: "bg-green-100 text-green-800" },
  rejettee: { libelle: "Rejetée", cls: "bg-red-100 text-red-700" },
};

export default function MessagerieAdminPage() {
  const [onglet, setOnglet] = useState<"messages" | "droit">("messages");
  const [nonLusSeuls, setNonLusSeuls] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [nonLus, setNonLus] = useState(0);
  const [demandes, setDemandes] = useState<Demande[]>([]);
  const [ouvert, setOuvert] = useState<string | null>(null);
  const [pret, setPret] = useState(false);
  const [refus, setRefus] = useState<string | null>(null);
  const toast = useToast();

  const charger = useCallback(async () => {
    setPret(false);
    if (onglet === "messages") {
      const r = await appelAPI<{ messages: Message[]; non_lus: number }>(
        `/api/contact${nonLusSeuls ? "?filtre=non_lus" : ""}`,
        {},
        false,
      );
      if (r.ok) {
        setMessages(r.corps.messages);
        setNonLus(r.corps.non_lus);
        setRefus(null);
      } else setRefus(r.statut === 403 ? "Messagerie réservée à la direction." : r.message);
    } else {
      const r = await appelAPI<{ demandes: Demande[] }>(`/api/droit-de-reponse`, {}, false);
      if (r.ok) {
        setDemandes(r.corps.demandes);
        setRefus(null);
      } else setRefus(r.statut === 403 ? "Messagerie réservée à la direction." : r.message);
    }
    setPret(true);
  }, [onglet, nonLusSeuls]);

  useEffect(() => {
    void charger();
  }, [charger]);

  // Ouvre un message et le marque « lu » au passage
  const ouvrir = async (m: Message) => {
    setOuvert(ouvert === m.id ? null : m.id);
    if (!m.lu) await marquer(m, true, false);
  };

  const marquer = async (m: Message, lu: boolean, notifier = true) => {
    const r = await appelAPI(`/api/contact/${m.id}`, { method: "PATCH", corps: { lu } }, false);
    if (!r.ok) return toast.show(r.message);
    setMessages((liste) => liste.map((x) => (x.id === m.id ? { ...x, lu } : x)));
    setNonLus((n) => Math.max(0, n + (lu ? -1 : 1)));
    if (notifier) toast.show(lu ? "Marqué comme lu" : "Marqué comme non lu");
  };

  // Traitement d'une demande de droit de réponse
  const traiter = async (d: Demande, statut: Demande["statut"]) => {
    const corps: Record<string, string> = { statut };
    if (statut === "rejettee") {
      const motif = window.prompt("Motif du rejet (3 caractères minimum) :");
      if (!motif || motif.trim().length < 3) return toast.show("Motif obligatoire");
      corps.motif_rejet = motif.trim();
    }
    if (statut === "publiee") {
      const texte = window.prompt("Texte de la réponse publiée (20 caractères minimum) :", d.reponse_publiee ?? "");
      if (!texte || texte.trim().length < 20) return toast.show("Texte de 20 caractères minimum");
      corps.reponse_publiee = texte.trim();
    }
    const r = await appelAPI(`/api/droit-de-reponse/${d.id}`, { method: "PATCH", corps }, false);
    if (!r.ok) return toast.show(r.message);
    toast.show(`Demande : ${STATUT_DEMANDE[statut].libelle.toLowerCase()}`);
    await charger();
  };

  return (
    <div>
      <h1 className="display text-2xl mb-1">Messagerie</h1>
      <p className="text-muted text-[14px] mb-5">
        Messages du formulaire de contact et demandes de droit de réponse — canal officiel du média.
      </p>

      <div className="flex flex-wrap items-center gap-1.5 mb-4" role="tablist" aria-label="Boîtes de réception">
        {[
          { id: "messages" as const, label: `Messages${nonLus ? ` (${nonLus} non lu${nonLus > 1 ? "s" : ""})` : ""}` },
          { id: "droit" as const, label: "Droit de réponse" },
        ].map((o) => (
          <button
            key={o.id}
            role="tab"
            aria-selected={onglet === o.id}
            onClick={() => setOnglet(o.id)}
            className={`text-[13px] px-3 py-1.5 rounded-full border transition ${
              onglet === o.id ? "bg-brand text-white border-brand font-bold" : "border-line hover:border-brand"
            }`}
          >
            {o.label}
          </button>
        ))}
        {onglet === "messages" && (
          <label className="ml-auto flex items-center gap-2 text-[13px] text-muted cursor-pointer">
            <input type="checkbox" checked={nonLusSeuls} onChange={(e) => setNonLusSeuls(e.target.checked)} />
            Non lus seulement
          </label>
        )}
      </div>

      {refus && (
        <div className="bg-red-50 border border-red-200 text-red-700 rounded-lg p-4 text-[14px] mb-4">{refus}</div>
      )}
      {!pret && !refus && <p className="text-muted text-[14px]">Chargement…</p>}

      {/* ---- Messages de contact ---- */}
      {pret && !refus && onglet === "messages" && (
        <div className="space-y-2.5">
          {messages.length === 0 && (
            <div className="bg-white border border-line rounded-lg p-8 text-center text-muted text-[14px]">
              Aucun message{nonLusSeuls ? " non lu" : ""}.
            </div>
          )}
          {messages.map((m) => (
            <div key={m.id} className={`bg-white border rounded-lg ${m.lu ? "border-line" : "border-brand-blue"}`}>
              <button
                onClick={() => void ouvrir(m)}
                aria-expanded={ouvert === m.id}
                className="w-full text-left px-4 py-3 flex flex-wrap items-baseline gap-x-3 gap-y-1"
              >
                {!m.lu && <span className="w-2 h-2 rounded-full bg-brand-blue shrink-0" aria-label="Non lu" />}
                <span className={`text-[14.5px] ${m.lu ? "" : "font-bold"}`}>{m.sujet}</span>
                <span className="text-[13px] text-muted">— {m.nom}</span>
                <span className="text-[12.5px] text-muted ml-auto">
                  {formatDate(m.cree_le)} · {formatHeure(m.cree_le)}
                </span>
              </button>
              {ouvert === m.id && (
                <div className="px-4 pb-4 border-t border-line pt-3">
                  {/* Texte affiché tel quel : React échappe tout HTML (aucune injection possible) */}
                  <p className="text-[15px] whitespace-pre-wrap break-words mb-3">{m.message}</p>
                  <div className="flex flex-wrap gap-2">
                    <a
                      href={`mailto:${encodeURIComponent(m.email)}?subject=${encodeURIComponent(`Re : ${m.sujet}`)}`}
                      className="btn-sm bg-brand-blue text-white text-[13px]"
                    >
                      Répondre à {m.email}
                    </a>
                    <button onClick={() => void marquer(m, !m.lu)} className="btn-sm bg-white border border-line text-[13px]">
                      Marquer comme {m.lu ? "non lu" : "lu"}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {/* ---- Droit de réponse ---- */}
      {pret && !refus && onglet === "droit" && (
        <div className="space-y-3">
          {demandes.length === 0 && (
            <div className="bg-white border border-line rounded-lg p-8 text-center text-muted text-[14px]">
              Aucune demande de droit de réponse.
            </div>
          )}
          {demandes.map((d) => (
            <div key={d.id} className="bg-white border border-line rounded-lg p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <div>
                  <span className="font-bold text-[14.5px]">{d.demandeur_nom}</span>
                  {d.organisation && <span className="text-[13px] text-muted ml-2">({d.organisation})</span>}
                  <span className="text-[12.5px] text-muted ml-2">{formatDate(d.cree_le)}</span>
                </div>
                <span className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${STATUT_DEMANDE[d.statut].cls}`}>
                  {STATUT_DEMANDE[d.statut].libelle}
                </span>
              </div>
              <p className="text-[15px] whitespace-pre-wrap break-words mb-2">{d.texte_demande}</p>
              <p className="text-[13px] text-muted mb-3">Contact : {d.contact}</p>
              {d.motif_rejet && (
                <p className="text-[13px] text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2 mb-3">
                  Motif du rejet : {d.motif_rejet}
                </p>
              )}
              {d.reponse_publiee && (
                <p className="text-[13px] bg-soft border border-line rounded px-3 py-2 mb-3">Réponse : {d.reponse_publiee}</p>
              )}
              <div className="flex flex-wrap gap-2">
                {d.statut === "recue" && (
                  <button onClick={() => void traiter(d, "en_cours")} className="btn-sm bg-brand-blue text-white text-[13px]">
                    Prendre en charge
                  </button>
                )}
                {(d.statut === "recue" || d.statut === "en_cours") && (
                  <>
                    <button onClick={() => void traiter(d, "traitee")} className="btn-sm bg-green-600 text-white text-[13px]">
                      Marquer traitée
                    </button>
                    <button onClick={() => void traiter(d, "publiee")} className="btn-sm bg-white border border-green-600 text-green-700 text-[13px]">
                      Publier la réponse
                    </button>
                    <button onClick={() => void traiter(d, "rejettee")} className="btn-sm bg-white border border-red-300 text-red-600 text-[13px]">
                      Rejeter (motivé)
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
