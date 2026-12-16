"use client";

import { useEffect, useState, Suspense } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useToast } from "@/components/Toast";
import { setSession } from "@/lib/client-api";
import type { Session } from "@/lib/types";

/**
 * Connexion / inscription LECTEUR (public) — requis pour commenter.
 * Branche sur /api/auth/connexion, /api/auth/inscription et
 * /api/auth/oubli (réinitialisation du mot de passe).
 */
function ConnexionInterne() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const redirection = params.get("redirect") || "/";
  const [mode, setMode] = useState<"connexion" | "inscription" | "oubli" | "nouveau-mot-de-passe">(
    params.get("mode") === "inscription" ? "inscription" : "connexion",
  );
  const [email, setEmail] = useState("");
  const [motDePasse, setMotDePasse] = useState("");
  const [nom, setNom] = useState("");
  const [jeton, setJeton] = useState(params.get("jeton") || "");
  const [enCours, setEnCours] = useState(false);
  const [lienRenvoye, setLienRenvoye] = useState<string | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (localStorage.getItem("d30_token")) router.replace(redirection);
  }, [router, redirection]);

  const soumettre = async (e: React.FormEvent) => {
    e.preventDefault();
    setEnCours(true);
    try {
      if (mode === "connexion") {
        const r = await fetch("/api/auth/connexion", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, mot_de_passe: motDePasse }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          toast.show((d as { erreur?: string }).erreur ?? "Connexion impossible");
          return;
        }
        const corps = d as { token: string; session: Session };
        setSession(corps.session, corps.token);
        toast.show(`Bienvenue, ${corps.session.nom_complet.split(" ")[0]} !`);
        router.replace(redirection);
      } else if (mode === "inscription") {
        const r = await fetch("/api/auth/inscription", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, mot_de_passe: motDePasse, nom_complet: nom }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          toast.show((d as { erreur?: string }).erreur ?? "Inscription impossible");
          return;
        }
        const corps = d as { token?: string; confirmationRequise?: boolean; session?: Session; message?: string };
        if (corps.token && corps.session) {
          setSession(corps.session, corps.token);
          toast.show("Compte créé — bienvenue !");
          router.replace(redirection);
        } else {
          toast.show(corps.message ?? "Confirmez votre e-mail puis connectez-vous.");
          setMode("connexion");
        }
      } else if (mode === "oubli") {
        const r = await fetch("/api/auth/oubli", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ email }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          toast.show((d as { erreur?: string }).erreur ?? "Demande impossible");
          return;
        }
        const corps = d as { message?: string; jeton?: string };
        toast.show(corps.message ?? "Demande envoyée.");
        if (corps.jeton) {
          // Mode local sans SMTP : le jeton est fourni directement
          setJeton(corps.jeton);
          setLienRenvoye(null);
          setMode("nouveau-mot-de-passe");
        } else {
          setLienRenvoye("Si le compte existe, un e-mail part à l'instant.");
        }
      } else {
        const r = await fetch("/api/auth/reinitialiser", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ jeton, mot_de_passe: motDePasse, email }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) {
          toast.show((d as { erreur?: string }).erreur ?? "Réinitialisation impossible");
          return;
        }
        toast.show("Mot de passe réinitialisé — connectez-vous.");
        setMode("connexion");
        setMotDePasse("");
      }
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
          <p className="text-muted text-[14px] uppercase tracking-[3px] mt-1">
            {mode === "inscription" ? "Créer un compte lecteur" : mode === "oubli" || mode === "nouveau-mot-de-passe" ? "Mot de passe oublié" : "Espace lecteur"}
          </p>
        </div>

        <form onSubmit={soumettre} className="bg-white border border-line rounded-xl shadow-[0_10px_40px_rgba(0,0,0,.08)] p-6">
          <h1 className="display text-lg mb-1">
            {mode === "connexion"
              ? "Connexion"
              : mode === "inscription"
                ? "Inscription"
                : mode === "oubli"
                  ? "Réinitialiser"
                  : "Nouveau mot de passe"}
          </h1>
          <p className="text-muted text-[13.5px] mb-5">
            {mode === "connexion"
              ? "Connectez-vous pour commenter les articles."
              : mode === "inscription"
                ? "Un compte lecteur suffit pour commenter (modération appliquée)."
                : mode === "oubli"
                  ? "Indiquez votre e-mail : nous vous enverrons un lien de réinitialisation."
                  : "Choisissez un mot de passe d'au moins 8 caractères."}
          </p>

          {mode === "inscription" && (
            <label className="block text-[13.5px] font-semibold mb-1.5">
              Nom complet
              <input
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                required
                minLength={2}
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white"
              />
            </label>
          )}

          {(mode !== "nouveau-mot-de-passe" || /^\d{6}$/.test(jeton)) && (
            <label className="block text-[13.5px] font-semibold mb-1.5">
              Adresse e-mail
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white"
              />
            </label>
          )}

          {mode === "nouveau-mot-de-passe" && (
            <label className="block text-[13.5px] font-semibold mb-1.5">
              Jeton reçu
              <input
                value={jeton}
                onChange={(e) => setJeton(e.target.value)}
                required
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white font-mono text-[12px]"
              />
            </label>
          )}

          {mode !== "oubli" && (
            <label className="block text-[13.5px] font-semibold mb-4">
              Mot de passe
              <input
                type="password"
                value={motDePasse}
                onChange={(e) => setMotDePasse(e.target.value)}
                required
                minLength={mode === "connexion" ? 1 : 8}
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm mt-1.5 outline-none focus:border-brand transition bg-white"
              />
            </label>
          )}

          {lienRenvoye && (
            <p className="text-[13px] text-green-700 bg-green-50 border border-green-200 rounded px-3 py-2 mb-4">
              {lienRenvoye}
            </p>
          )}

          <button
            type="submit"
            disabled={enCours}
            className="w-full bg-brand text-white font-bold py-2.5 rounded-lg text-[15px] disabled:opacity-60"
          >
            {enCours
              ? "…"
              : mode === "connexion"
                ? "Se connecter"
                : mode === "inscription"
                  ? "Créer mon compte"
                  : mode === "oubli"
                    ? "Envoyer le lien"
                    : "Réinitialiser"}
          </button>

          <div className="flex items-center justify-between mt-4 text-[13.5px]">
            {mode === "connexion" ? (
              <>
                <button type="button" onClick={() => setMode("oubli")} className="text-brand hover:underline">
                  Mot de passe oublié ?
                </button>
                <button type="button" onClick={() => setMode("inscription")} className="text-brand hover:underline">
                  Créer un compte
                </button>
              </>
            ) : (
              <button type="button" onClick={() => setMode("connexion")} className="text-brand hover:underline">
                ← Retour à la connexion
              </button>
            )}
          </div>
        </form>

        <p className="text-center text-[13px] text-muted mt-4">
          <Link href="/admin/connexion" className="hover:text-brand">
            Accès rédaction (back-office) →
          </Link>
        </p>
      </div>
    </div>
  );
}

export default function ConnexionPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-muted">Chargement…</div>}>
      <ConnexionInterne />
    </Suspense>
  );
}
