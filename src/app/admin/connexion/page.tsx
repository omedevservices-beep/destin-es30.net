"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { setSession } from "@/lib/client-api";
import { useToast } from "@/components/Toast";
import type { Session } from "@/lib/types";

/**
 * Connexion au back-office — RÉELLE : POST /api/auth/connexion
 * (GoTrue en production, comptes locaux en dev/test) → JWT stocké,
 * toutes les pages admin appellent ensuite les API avec ce Bearer.
 */
export default function ConnexionPage() {
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [enCours, setEnCours] = useState(false);
  const router = useRouter();
  const toast = useToast();

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !motDePasse) {
      toast.show("E-mail et mot de passe requis");
      return;
    }
    setEnCours(true);
    try {
      const r = await fetch("/api/auth/connexion", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: email.trim(), mot_de_passe: motDePasse }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.show((d as { erreur?: string }).erreur ?? "Connexion impossible");
        return;
      }
      const corps = d as { token: string; session: Session };
      setSession(corps.session, corps.token);
      toast.show(`Bienvenue, ${corps.session.nom_complet.split(" ")[0]} !`);
      router.replace("/admin");
    } finally {
      setEnCours(false);
    }
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-[430px]">
        <div className="text-center mb-6">
          <Link href="/" className="display text-[26px] text-brand-blue">
            DESTINÉES30<em className="not-italic text-brand">.NET</em>
          </Link>
          <p className="text-muted text-[14px] uppercase tracking-[3px] mt-1">Back-office — accès réservé</p>
        </div>

        <form onSubmit={onSubmit} className="bg-white border border-line rounded-xl shadow-[0_10px_40px_rgba(0,0,0,.08)] p-6">
          <h1 className="display text-lg mb-1">Connexion</h1>
          <p className="text-muted text-[13.5px] mb-5">
            Identifiants de la rédaction (matrice de rôles du cahier, §3.3).
          </p>

          <label className="block text-[13.5px] font-semibold mb-1.5">
            Adresse e-mail
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
              className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white"
            />
          </label>

          <label className="block text-[13.5px] font-semibold mb-5">
            Mot de passe
            <input
              type="password"
              value={motDePasse}
              onChange={(e) => setMotDePasse(e.target.value)}
              required
              autoComplete="current-password"
              className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white"
            />
          </label>

          <button
            type="submit"
            disabled={enCours}
            className="w-full btn-sm justify-center bg-brand text-white font-bold py-3 text-[15px] disabled:opacity-60"
          >
            {enCours ? "…" : "Se connecter"}
          </button>

          <div className="flex items-center justify-between mt-4 text-[13px]">
            <Link href="/connexion?mode=oubli" className="text-brand hover:underline">
              Mot de passe oublié ?
            </Link>
            <Link href="/connexion" className="text-muted hover:text-brand">
              Espace lecteur →
            </Link>
          </div>
        </form>
      </div>
    </div>
  );
}
