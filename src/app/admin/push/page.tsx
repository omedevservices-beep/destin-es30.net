"use client";

import { useCallback, useEffect, useState } from "react";
import { appelAPI, getSession } from "@/lib/client-api";
import type { EnvoiAdmin } from "@/lib/store";
import type { Rubrique, Session } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { useToast } from "@/components/Toast";

const champ =
  "w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand transition bg-white";

type Abonne = {
  id: string;
  appareil: string | null;
  rubriques: string[];
  urgent: boolean;
  actif: boolean;
  cree_le: string;
};

/**
 * Notifications push — composition RÉELLE (POST /api/push/envoyer :
 * envoi en file + traitement immédiat) et historique depuis la base.
 */
export default function PushAdminPage() {
  const [titre, setTitre] = useState("");
  const [message, setMessage] = useState("");
  const [rubrique, setRubrique] = useState("");
  const [rubriques, setRubriques] = useState<Rubrique[]>([]);
  const [urgent, setUrgent] = useState(false);
  const [envois, setEnvois] = useState<EnvoiAdmin[]>([]);
  const [abonnes, setAbonnes] = useState<Abonne[]>([]);
  const [totalAbonnes, setTotalAbonnes] = useState(0);
  const [pret, setPret] = useState(false);
  const [session, setSessionState] = useState<Session | null>(null);
  const [enCours, setEnCours] = useState(false);
  const toast = useToast();

  const charger = useCallback(async () => {
    const [env, rubs] = await Promise.all([
      appelAPI<{ envois: EnvoiAdmin[]; abonnes: number; abonnesDetail: Abonne[] }>(
        "/api/push/envois",
        {},
        false,
      ),
      fetch("/api/rubriques").then((r) => r.json()) as Promise<{ rubriques?: Rubrique[] }>,
    ]);
    if (env.ok) {
      setEnvois(env.corps.envois);
      setTotalAbonnes(env.corps.abonnes);
      setAbonnes(env.corps.abonnesDetail);
    }
    const liste = rubs.rubriques ?? [];
    setRubriques(liste);
    if (liste[0]) setRubrique((r) => r || liste[0].slug);
    setPret(true);
  }, []);

  useEffect(() => {
    setSessionState(getSession());
    void charger();
  }, [charger]);

  const envoyer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!titre.trim() || !message.trim()) {
      toast.show("Titre et message obligatoires");
      return;
    }
    setEnCours(true);
    try {
      const r = await appelAPI<{ file: { destinaires: number } }>("/api/push/envoyer", {
        method: "POST",
        corps: {
          titre: titre.trim(),
          message: message.trim(),
          rubrique: urgent ? undefined : rubrique || undefined,
          urgent,
        },
      }, false);
      if (!r.ok) return toast.show(r.message);
      toast.show(`Notification en file — ${r.corps.file.destinaires} destinataire(s) traité(s)`);
      setTitre("");
      setMessage("");
      await charger();
    } finally {
      setEnCours(false);
    }
  };

  const peutEnvoyer = session && (session.role === "directeur_general" || session.role === "redacteur_en_chef");

  return (
    <div>
      <h1 className="display text-2xl mb-1">Notifications push</h1>
      <p className="text-muted text-[14px] mb-5">
        {totalAbonnes} abonnés actifs · envoi réservé au DG et au rédacteur en chef (cahier §3.3)
      </p>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_300px] gap-5">
        {/* Composition */}
        <form onSubmit={envoyer} className="bg-white border border-line rounded-lg p-5 h-fit">
          <h2 className="display text-[15px] uppercase mb-4">Nouvel envoi</h2>
          <div className="space-y-3.5">
            <div>
              <label className="block text-[13.5px] font-semibold mb-1.5">Titre *</label>
              <input value={titre} onChange={(e) => setTitre(e.target.value)} className={champ} placeholder="Ex. 🚨 Motion rejetée à l'Assemblée" />
            </div>
            <div>
              <label className="block text-[13.5px] font-semibold mb-1.5">Message * <span className="text-muted font-normal">(max 140 car.)</span></label>
              <input
                value={message}
                maxLength={140}
                onChange={(e) => setMessage(e.target.value)}
                className={champ}
                placeholder="Résumé de l'info…"
              />
              <p className="text-[12px] text-muted mt-1">{message.length}/140</p>
            </div>
            <div className="flex gap-4 items-end">
              <div className="flex-1">
                <label className="block text-[13.5px] font-semibold mb-1.5">Rubrique cible</label>
                <select value={rubrique} onChange={(e) => setRubrique(e.target.value)} className={champ} disabled={urgent}>
                  {rubriques.map((r) => (
                    <option key={r.slug} value={r.slug}>
                      {r.nom}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 text-[14px] font-semibold pb-2.5 cursor-pointer">
                <input type="checkbox" checked={urgent} onChange={(e) => setUrgent(e.target.checked)} className="w-4 h-4 accent-brand" />
                🚨 Urgent
              </label>
            </div>

            <div className="bg-soft border border-line rounded-lg px-3.5 py-2.5 text-[13.5px]">
              Abonnés actifs : <strong className="text-brand">{totalAbonnes}</strong>
              <span className="text-muted"> — la fréquence (≤1/h) et les cibles sont appliquées en base.</span>
            </div>

            <button
              type="submit"
              disabled={!peutEnvoyer || enCours}
              className="btn-sm w-full justify-center bg-brand text-white font-bold py-3 disabled:opacity-40"
            >
              {enCours ? "…" : "🔔 Envoyer la notification"}
            </button>
            {!peutEnvoyer && <p className="text-[12.5px] text-muted italic">Connectez-vous en tant que DG ou rédacteur en chef pour envoyer.</p>}
          </div>
        </form>

        {/* Abonnés (sans secrets) */}
        <div className="bg-white border border-line rounded-lg overflow-hidden h-fit">
          <div className="px-4 py-3 border-b border-line">
            <h2 className="display text-[14px] uppercase">Abonnés</h2>
          </div>
          <ul className="divide-y divide-line text-[13.5px] max-h-[420px] overflow-y-auto">
            {abonnes.length === 0 && <li className="px-4 py-3 text-muted">{pret ? "Aucun abonné." : "Chargement…"}</li>}
            {abonnes.map((a) => (
              <li key={a.id} className="px-4 py-2.5 flex justify-between items-center gap-2">
                <div className="min-w-0">
                  <p className="font-semibold truncate">{a.appareil || "Appareil"}</p>
                  <p className="text-[12px] text-muted truncate">
                    {[...a.rubriques, ...(a.urgent ? ["urgent"] : [])].join(" · ") || "toutes rubriques"}
                  </p>
                </div>
                <span className={`text-[11px] font-bold uppercase px-2 py-0.5 rounded-full shrink-0 ${a.actif ? "bg-green-100 text-green-700" : "bg-slate-100 text-slate-500"}`}>
                  {a.actif ? "actif" : "inactif"}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Historique des envois */}
      <div className="bg-white border border-line rounded-lg overflow-hidden mt-6">
        <div className="px-4 py-3 border-b border-line">
          <h2 className="display text-[14px] uppercase">Historique des envois</h2>
        </div>
        <table className="w-full text-left text-[13.5px]">
          <thead className="bg-soft text-[12px] uppercase text-muted">
            <tr>
              <th className="px-4 py-2.5">Titre</th>
              <th className="px-4 py-2.5">Cible</th>
              <th className="px-4 py-2.5">Destinataires</th>
              <th className="px-4 py-2.5">Clics</th>
              <th className="px-4 py-2.5">Date</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {envois.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-4 text-center text-muted">{pret ? "Aucun envoi." : "Chargement…"}</td></tr>
            )}
            {envois.map((e) => (
              <tr key={e.id}>
                <td className="px-4 py-2.5 font-medium">{e.titre}</td>
                <td className="px-4 py-2.5 text-muted">{e.urgent ? "urgent" : e.rubrique ?? "toutes"}</td>
                <td className="px-4 py-2.5">{Number(e.destinataires)}</td>
                <td className="px-4 py-2.5">{e.clics}</td>
                <td className="px-4 py-2.5 text-muted">{e.envoye_le ? formatDate(e.envoye_le) : formatDate(e.cree_le)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
