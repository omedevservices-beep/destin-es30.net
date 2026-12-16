"use client";

import { useCallback, useEffect, useState } from "react";
import { appelAPI, getSession } from "@/lib/client-api";
import { ROLE_LABEL, type UtilisateurAdmin } from "@/lib/store";
import { useToast } from "@/components/Toast";
import type { Session } from "@/lib/types";

const ROLE_BADGE: Record<string, string> = {
  directeur_general: "bg-brand-blue text-white",
  redacteur_en_chef: "bg-brand text-white",
  journaliste: "bg-blue-100 text-blue-700",
  moderateur: "bg-amber-100 text-amber-700",
  lecteur: "bg-slate-100 text-slate-600",
};

const champ =
  "w-full border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-brand transition bg-white";

/**
 * Gestion des comptes et rôles (§3.3) — RÉEL :
 * liste /api/users (DG), désactivation + motif, réactivation,
 * invitation d'un membre (jeton affiché), bannissement affiché.
 */
export default function UtilisateursPage() {
  const [session, setSessionState] = useState<Session | null>(null);
  const [users, setUsers] = useState<UtilisateurAdmin[]>([]);
  const [pret, setPret] = useState(false);
  const [inviteOuverte, setInviteOuverte] = useState(false);
  const [invEmail, setInvEmail] = useState("");
  const [invNom, setInvNom] = useState("");
  const [invRole, setInvRole] = useState("journaliste");
  const [jetonInvite, setJetonInvite] = useState<string | null>(null);
  const [enCours, setEnCours] = useState(false);
  const toast = useToast();

  const charger = useCallback(async () => {
    const r = await appelAPI<{ users: UtilisateurAdmin[] }>("/api/users", {}, false);
    if (r.ok) setUsers(r.corps.users);
    setPret(true);
  }, []);

  useEffect(() => {
    setSessionState(getSession());
    void charger();
  }, [charger]);

  const estDG = session?.role === "directeur_general";

  const basculer = async (u: UtilisateurAdmin) => {
    if (!estDG) {
      toast.show("Seul le Directeur général gère les comptes (§3.3)");
      return;
    }
    if (u.actif) {
      const motif = window.prompt(`Motif de la désactivation de ${u.nom_complet} (3 car. min) :`);
      if (!motif || motif.trim().length < 3) return toast.show("Désactivation annulée — motif obligatoire");
      const r = await appelAPI(`/api/users/${u.id}`, {
        method: "PATCH",
        corps: { action: "desactiver", motif: motif.trim() },
      }, false);
      if (!r.ok) return toast.show(r.message);
      toast.show(`${u.nom_complet} — compte désactivé`);
    } else {
      const r = await appelAPI(`/api/users/${u.id}`, { method: "PATCH", corps: { action: "reactiver" } }, false);
      if (!r.ok) return toast.show(r.message);
      toast.show(`${u.nom_complet} — compte réactivé`);
    }
    await charger();
  };

  const inviter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!invEmail.trim() || !invNom.trim()) return toast.show("E-mail et nom requis");
    setEnCours(true);
    try {
      const r = await appelAPI<{ jeton: string; expire_le: string }>("/api/users/inviter", {
        method: "POST",
        corps: { email: invEmail.trim(), nom_complet: invNom.trim(), role: invRole },
      }, false);
      if (!r.ok) return toast.show(r.message);
      setJetonInvite(r.corps.jeton);
      setInvEmail("");
      setInvNom("");
      toast.show("Invitation créée — transmettez le jeton");
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-3 mb-5">
        <div>
          <h1 className="display text-2xl mb-1">Utilisateurs &amp; rôles</h1>
          <p className="text-muted text-[14px]">
            Matrice des permissions du cahier de charges (§3.3) — la gestion des comptes appartient au
            Directeur général (article 3).
          </p>
        </div>
        {estDG && (
          <button
            onClick={() => setInviteOuverte((v) => !v)}
            className="btn-sm bg-brand text-white font-bold px-4 py-2.5"
          >
            + Inviter un membre
          </button>
        )}
      </div>

      {inviteOuverte && (
        <form onSubmit={inviter} className="bg-white border border-line rounded-lg p-4 mb-5 grid sm:grid-cols-3 gap-3">
          <label className="text-[13px] font-semibold">
            E-mail
            <input type="email" value={invEmail} onChange={(e) => setInvEmail(e.target.value)} className={`${champ} mt-1`} required />
          </label>
          <label className="text-[13px] font-semibold">
            Nom complet
            <input value={invNom} onChange={(e) => setInvNom(e.target.value)} className={`${champ} mt-1`} required minLength={2} />
          </label>
          <label className="text-[13px] font-semibold">
            Rôle
            <select value={invRole} onChange={(e) => setInvRole(e.target.value)} className={`${champ} mt-1`}>
              {["directeur_general", "redacteur_en_chef", "journaliste", "moderateur"].map((r) => (
                <option key={r} value={r}>{ROLE_LABEL[r]}</option>
              ))}
            </select>
          </label>
          <div className="sm:col-span-3 flex items-center gap-3">
            <button type="submit" disabled={enCours} className="btn-sm bg-brand text-white font-bold px-5 py-2 disabled:opacity-60">
              {enCours ? "…" : "Créer l'invitation"}
            </button>
            {jetonInvite && (
              <span className="text-[13px] font-mono bg-soft border border-line rounded px-3 py-1.5 break-all">
                jeton : {jetonInvite}
              </span>
            )}
          </div>
          <p className="sm:col-span-3 text-[12.5px] text-muted">
            L&apos;invité créera son compte via « Créer un compte » puis saisira ce jeton
            (POST /api/invitations/accepter). Jeton valable 72 h.
          </p>
        </form>
      )}

      <div className="bg-white border border-line rounded-lg overflow-x-auto">
        <table className="w-full text-left text-[14px] min-w-[640px]">
          <thead className="bg-soft text-[12.5px] uppercase tracking-wide text-muted">
            <tr>
              <th className="px-4 py-3">Nom complet</th>
              <th className="px-4 py-3">Rôle</th>
              <th className="px-4 py-3">E-mail</th>
              <th className="px-4 py-3">Statut</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {!pret && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">Chargement…</td></tr>
            )}
            {pret && users.length === 0 && (
              <tr><td colSpan={5} className="px-4 py-6 text-center text-muted">Aucun compte (ou accès refusé).</td></tr>
            )}
            {users.map((p) => (
              <tr key={p.id} className="hover:bg-soft/60">
                <td className="px-4 py-3">
                  <p className="font-semibold">{p.nom_complet}</p>
                  <p className="text-[12.5px] text-muted">{Number(p.articles)} article(s)</p>
                </td>
                <td className="px-4 py-3">
                  <span className={`text-[11.5px] font-bold uppercase px-2 py-1 rounded-full ${ROLE_BADGE[p.role] ?? "bg-slate-100 text-slate-600"}`}>
                    {ROLE_LABEL[p.role] ?? p.role}
                  </span>
                </td>
                <td className="px-4 py-3 text-muted text-[13px]">{p.email ?? "—"}</td>
                <td className="px-4 py-3">
                  <span className={`text-[12px] font-semibold ${!p.actif ? "text-red-600" : p.banni ? "text-amber-600" : "text-green-700"}`}>
                    {!p.actif ? "● désactivé" : p.banni ? "● banni" : "● actif"}
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    onClick={() => void basculer(p)}
                    className={`text-[13px] font-semibold hover:underline ${estDG ? "text-brand" : "text-muted"}`}
                  >
                    {p.actif ? "Désactiver" : "Réactiver"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Rappel de la matrice */}
      <div className="bg-soft border border-line rounded-lg p-5 mt-6 overflow-x-auto">
        <h2 className="display text-[14px] uppercase mb-3">Rappel de la matrice (§3.3)</h2>
        <table className="w-full text-[13px] min-w-[560px]">
          <thead>
            <tr className="text-muted text-left">
              <th className="py-1.5 pr-3">Permission</th>
              <th className="py-1.5 px-2 text-center">DG</th>
              <th className="py-1.5 px-2 text-center">Réd. en chef</th>
              <th className="py-1.5 px-2 text-center">Journaliste</th>
              <th className="py-1.5 px-2 text-center">Modérateur</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {[
              ["Rédiger / soumettre", 1, 1, 1, 0],
              ["Publier / retirer", 1, 1, 0, 0],
              ["Modérer les commentaires", 1, 1, 1, 1],
              ["Envoyer une notification push", 1, 1, 0, 0],
              ["Consulter le journal d'audit", 1, 1, 0, 0],
              ["Gérer les comptes", 1, 0, 0, 0],
            ].map(([label, ...vals]) => (
              <tr key={label as string}>
                <td className="py-1.5 pr-3 font-medium">{label}</td>
                {vals.map((v, i) => (
                  <td key={i} className="py-1.5 px-2 text-center">
                    {v ? <span className="text-green-600 font-bold">✓</span> : <span className="text-red-400">✗</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
