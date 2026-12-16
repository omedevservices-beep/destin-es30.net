"use client";

import { useState } from "react";
import { useToast } from "./Toast";

type Champ = { name: string; label: string; type?: string; required?: boolean; full?: boolean };
type Props = {
  titre: string;
  intro?: string;
  champs: Champ[];
  bouton: string;
  succes: string;
  /** Route API réelle qui reçoit le formulaire (POST JSON). */
  endpoint: string;
  /** Variante = schéma d'API attendu (aucune fonction depuis le serveur). */
  variante: "contact" | "droit-reponse";
};

/** Corps POST selon la route API (mapping interne — server → client sans fonction). */
function corpsPour(variante: Props["variante"], d: Record<string, string>): Record<string, unknown> {
  if (variante === "droit-reponse") {
    return {
      demandeur_nom: d.demandeur,
      organisation: d.organisation || undefined,
      contact: d.email,
      texte_demande: d.texte,
      ...(d.article && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.article) ? { article_slug: d.article } : {}),
      site: d.site ?? "",
    };
  }
  return { ...d, site: d.site ?? "" };
}

/**
 * Formulaire générique branché sur une API réelle (contact, droit de
 * réponse) — honeypot `site` inclus pour les robots.
 */
export default function FormDemo({ titre, intro, champs, bouton, succes, endpoint, variante }: Props) {
  const [sent, setSent] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const toast = useToast();

  const onSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (!form.checkValidity()) {
      toast.show("Veuillez compléter les champs obligatoires");
      return;
    }
    const donnees: Record<string, string> = {};
    for (const c of champs) {
      const champ = form.elements.namedItem(c.name);
      if (champ instanceof HTMLInputElement || champ instanceof HTMLTextAreaElement) {
        donnees[c.name] = champ.value;
      }
    }
    setEnvoi(true);
    try {
      const r = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(corpsPour(variante, donnees)),
      });
      const corps = await r.json().catch(() => ({}));
      if (!r.ok) {
        toast.show((corps as { erreur?: string }).erreur ?? "Envoi impossible — réessayez");
        return;
      }
      form.reset();
      setSent(true);
      toast.show(succes);
    } catch {
      toast.show("Réseau indisponible — réessayez");
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <div className="bg-soft border border-line rounded-lg p-6">
      <h2 className="display text-lg mb-1.5">{titre}</h2>
      {intro && <p className="text-muted text-[14.5px] mb-4">{intro}</p>}

      {sent && (
        <div className="bg-green-50 border border-green-300 text-green-800 text-[14.5px] px-4 py-3 rounded mb-4">
          ✅ {succes}
        </div>
      )}

      <form onSubmit={onSubmit} className="grid sm:grid-cols-2 gap-4" noValidate>
        {champs.map((c) => (
          <div key={c.name} className={c.full ? "sm:col-span-2" : ""}>
            <label htmlFor={c.name} className="block text-[13.5px] font-semibold mb-1.5">
              {c.label} {c.required && <span className="text-brand">*</span>}
            </label>
            {c.type === "textarea" ? (
              <textarea
                id={c.name}
                name={c.name}
                required={c.required}
                rows={5}
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition resize-y bg-white"
              />
            ) : (
              <input
                id={c.name}
                name={c.name}
                type={c.type || "text"}
                required={c.required}
                className="w-full border border-line rounded-lg px-3.5 py-2.5 text-sm outline-none focus:border-brand-blue focus:shadow-[0_0_0_3px_rgba(1,81,210,.15)] transition bg-white"
              />
            )}
          </div>
        ))}
        {/* Honeypot anti-robots (invisible) */}
        <input
          type="text"
          name="site"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          className="absolute w-px h-px opacity-0 pointer-events-none"
        />
        <div className="sm:col-span-2">
          <button type="submit" disabled={envoi} className="btn-sm bg-brand text-white font-bold px-6 py-2.5 text-[15px] disabled:opacity-60">
            {envoi ? "Envoi…" : bouton}
          </button>
        </div>
      </form>
    </div>
  );
}
