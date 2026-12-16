// =====================================================================
// Réponses JSON + traduction des erreurs PostgreSQL/RLS en HTTP.
// Codes métier : DROIT→403 · VALIDATION→400 · CONFLIT→409 ·
// FREQUENCE→429 · TABLE_IMMUABLE→409 · RLS→403 · inconnu→500.
// =====================================================================

export function json(data: unknown, status = 200, entetes?: HeadersInit): Response {
  return Response.json(data, { status, headers: entetes });
}

export function erreur(message: string, status: number): Response {
  return Response.json({ erreur: message }, { status });
}

/** Analyse une erreur remontée par PostgreSQL / le serveur. */
export function versHttp(e: unknown): Response {
  const msg = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: string } | null)?.code;
  const statutExplicite = (e as { status?: unknown } | null)?.status;

  // Statut posé explicitement par la route (ex. « introuvable » →404)
  if (typeof statutExplicite === "number") return erreur(msg, statutExplicite);

  if (msg.includes("row-level security")) return erreur("Accès refusé", 403);
  if (code === "42501" || msg.startsWith("DROIT:")) return erreur(msg.replace(/^DROIT:\s*/, ""), 403);
  if (code === "22023" || msg.startsWith("VALIDATION:"))
    return erreur(msg.replace(/^VALIDATION:\s*/, ""), 400);
  // FREQUENCE partage le code55000 avec CONFLIT : le message tranche.
  if (msg.startsWith("FREQUENCE:")) return erreur(msg.replace(/^FREQUENCE:\s*/, ""), 429);
  if (code === "55000" || msg.startsWith("CONFLIT:"))
    return erreur(msg.replace(/^CONFLIT:\s*/, ""), 409);
  if (code === "23514" || msg.includes("TABLE_IMMUABLE"))
    return erreur("Article non modifiable directement (publié ou retiré) — utilisez une action du workflow", 409);
  if (code === "23505") return erreur("Conflit : cet enregistrement existe déjà", 409);
  if (msg.includes("Authentification requise")) return erreur(msg, 401);

  console.error("[api] erreur non mappée :", e);
  return erreur("Erreur interne", 500);
}

/** Erreur Zod →400 avec le détail des champs. */
export function erreurZod(issues: ReadonlyArray<{ path: readonly PropertyKey[]; message: string }>): Response {
  return Response.json(
    {
      erreur: "Données invalides",
      champs: issues.map((i) => ({ champ: i.path.map((p) => String(p)).join("."), message: i.message })),
    },
    { status: 400 },
  );
}
