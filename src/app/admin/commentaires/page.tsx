"use client";

import { useCallback, useEffect, useState } from "react";
import { appelAPI, getSession } from "@/lib/client-api";
import { STATUT_LABEL } from "@/lib/store";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/Toast";
import type { Session } from "@/lib/types";

type Ligne = {
  id: string;
  contenu: string;
  statut: string;
  cree_le: string;
  motif: string | null;
  auteur: string;
  article_slug?: string;
};

const ONGLETS = [
  { id: "en_attente", label: "En attente" },
  { id: "approuve", label: "Approuvés" },
  { id: "refuse", label: "Refusés" },
  { id: "signale", label: "Signalés" },
] as const;

/** Modération des commentaires — listes et actions RÉELLES (API). */
export default function CommentairesAdminPage() {
  const [session, setSessionState] = useState<Session | null>(null);
  const [onglet, setOnglet] = useState<(typeof ONGLETS)[number]["id"]>("en_attente");
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [total, setTotal] = useState(0);
  const [pret, setPret] = useState(false);
  const toast = useToast();

  const charger = useCallback(async () => {
    const r = await appelAPI<{ commentaires: Ligne[]; total: number }>(
      `/api/comments?statut=${onglet}&limite=50`,
      {},
      false,
    );
    if (r.ok) {
      setLignes(r.corps.commentaires);
      setTotal(r.corps.total);
    } else if (r.statut === 403) {
      setLignes([]);
      setTotal(0);
    }
    setPret(true);
  }, [onglet]);

  useEffect(() => {
    setSessionState(getSession());
    void charger();
  }, [charger]);

  const agir = async (id: string, action: "approuver" | "refuser" | "masquer") => {
    let motif: string | undefined;
    if (action !== "approuver") {
      const saisi = window.prompt(
        action === "refuser" ? "Motif du refus (3 car. min) :" : "Motif du masquage (3 car. min) :",
      );
      if (!saisi || saisi.trim().length < 3) return toast.show("Motif obligatoire");
      motif = saisi.trim();
    }
    const r = await appelAPI(`/api/comments/${id}`, {
      method: "PATCH",
      corps: { action, motif },
    }, false);
    if (!r.ok) return toast.show(r.message);
    toast.show(`Commentaire ${action === "approuver" ? "approuvé" : action === "refuser" ? "refusé" : "masqué"}`);
    await charger();
  };

  const peutModerer = !!session && session.role !== "journaliste" && session.role !== "lecteur";

  return (
    <div>
      <h1 className="display text-2xl mb-1">Commentaires</h1>
      <p className="text-muted text-[14px] mb-5">
        {total} dans « {ONGLETS.find((o) => o.id === onglet)?.label} » · modération réelle (base)
      </p>

      <div className="flex flex-wrap gap-1.5 mb-4">
        {ONGLETS.map((o) => (
          <button
            key={o.id}
            onClick={() => setOnglet(o.id)}
            className={`text-[13px] px-3 py-1.5 rounded-full border transition ${
              onglet === o.id ? "bg-brand text-white border-brand font-bold" : "border-line hover:border-brand"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {!pret && <p className="text-muted text-[14px]">Chargement…</p>}
        {pret && lignes.length === 0 && (
          <div className="bg-white border border-line rounded-lg p-8 text-center text-muted text-[14px]">
            Aucun commentaire dans cet état.
          </div>
        )}
        {lignes.map((c) => (
          <div
            key={c.id}
            className={`bg-white border rounded-lg p-4 ${
              c.statut === "en_attente" ? "border-amber-300" : "border-line"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div>
                <span className="font-bold text-[14.5px]">{c.auteur}</span>
                <span className="text-[12.5px] text-muted ml-2">{formatDate(c.cree_le)}</span>
                {c.article_slug && (
                  <span className="text-[12.5px] text-muted ml-2">· article : {c.article_slug}</span>
                )}
              </div>
              <span
                className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${
                  c.statut === "approuve"
                    ? "bg-green-100 text-green-700"
                    : c.statut === "en_attente"
                      ? "bg-amber-100 text-amber-700"
                      : "bg-red-100 text-red-700"
                }`}
              >
                {STATUT_LABEL[c.statut] ?? c.statut}
              </span>
            </div>
            <p className="text-[15px] mb-3">{c.contenu}</p>
            {c.motif && (
              <p className="text-[13px] text-red-600 bg-red-50 border border-red-200 rounded px-3 py-2 mb-3">
                Motif : {c.motif}
              </p>
            )}
            {peutModerer && (
              <div className="flex flex-wrap gap-2">
                {c.statut !== "approuve" && (
                  <button onClick={() => void agir(c.id, "approuver")} className="btn-sm bg-green-600 text-white text-[13px]">
                    ✓ Approuver
                  </button>
                )}
                {c.statut !== "refuse" && (
                  <button onClick={() => void agir(c.id, "refuser")} className="btn-sm bg-white border border-red-300 text-red-600 text-[13px]">
                    ✗ Refuser
                  </button>
                )}
                {c.statut !== "masque" && (
                  <button onClick={() => void agir(c.id, "masquer")} className="btn-sm bg-white border border-line text-muted text-[13px]">
                    🙈 Masquer
                  </button>
                )}
              </div>
            )}
          </div>
        ))}
      </div>

      <p className="text-[13px] text-muted mt-4 italic">
        Charte de modération : respect de la dignité humaine et de la vie privée (article 4 du cahier de
        décharge). Tout refus est motivé et journalisé.
      </p>
    </div>
  );
}
