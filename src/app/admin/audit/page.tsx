"use client";

import { useEffect, useState } from "react";
import { appelAPI } from "@/lib/client-api";
import { formatDate } from "@/lib/utils";

type Entree = {
  id: number;
  acteur_id: string | null;
  acteur_role: string;
  action: string;
  cible_type: string | null;
  cible_id: string | null;
  details: Record<string, unknown> | null;
  cree_le: string;
};

const ACTION_COLOR: Record<string, string> = {
  publication: "bg-green-100 text-green-700",
  validation: "bg-green-100 text-green-700",
  rectification: "bg-amber-100 text-amber-700",
  retrait: "bg-red-100 text-red-700",
  "modération": "bg-red-100 text-red-700",
  "rôle": "bg-purple-100 text-purple-700",
  connexion: "bg-slate-100 text-slate-600",
  sauvegarde: "bg-blue-100 text-blue-700",
  push: "bg-blue-100 text-blue-700",
};

/** Journal d'audit immuable (article 5) — lecture via /api/audit. */
export default function AuditPage() {
  const [lignes, setLignes] = useState<Entree[]>([]);
  const [erreur, setErreur] = useState<string | null>(null);
  const [pret, setPret] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = await appelAPI<{ journaux: Entree[] }>("/api/audit?limite=100", {}, false);
      if (r.ok) setLignes(r.corps.journaux);
      else setErreur(r.message);
      setPret(true);
    })();
  }, []);

  return (
    <div>
      <h1 className="display text-2xl mb-1">Journal d&apos;audit</h1>
      <p className="text-muted text-[14px] mb-5">
        Historique des actions sensibles — traçabilité conforme à l&apos;article 5 du cahier de décharge.
        {pret && !erreur ? ` ${lignes.length} entrées.` : ""}
      </p>

      {erreur && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-[14px] rounded-lg px-4 py-3 mb-4">
          {erreur}
        </div>
      )}

      <div className="bg-white border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left text-[13.5px] min-w-[640px]">
          <thead className="bg-soft text-[12px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Date &amp; heure</th>
              <th className="px-4 py-3">Acteur</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Cible</th>
              <th className="px-4 py-3">Détails</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {!pret && (
              <tr><td colSpan={5} className="px-4 py-8 text-center text-muted">Chargement…</td></tr>
            )}
            {lignes.map((l) => (
              <tr key={l.id} className="hover:bg-soft/60">
                <td className="px-4 py-3 text-muted whitespace-nowrap">{formatDate(l.cree_le)}</td>
                <td className="px-4 py-3 font-semibold">{l.acteur_role}</td>
                <td className="px-4 py-3">
                  <span className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${ACTION_COLOR[l.action] || "bg-slate-100 text-slate-600"}`}>
                    {l.action}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted max-w-[220px] truncate">
                  {l.cible_type ?? "—"}
                  {l.cible_id ? ` #${l.cible_id.slice(0, 8)}` : ""}
                </td>
                <td className="px-4 py-3 text-muted">
                  {l.details ? JSON.stringify(l.details).slice(0, 90) : "—"}
                </td>
              </tr>
            ))}
            {pret && !erreur && lignes.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-muted">
                  Aucune entrée.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <p className="text-[13px] text-muted mt-3 italic">
        ⚠️ Ce journal est en écriture seule (déclencheur SQL) : aucune modification ni suppression
        n&apos;est possible, même pour l&apos;administrateur.
      </p>
    </div>
  );
}
