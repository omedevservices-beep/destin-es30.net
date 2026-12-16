// =====================================================================
// Client API — session (JWT) stockée côté navigateur + appel fetch
// avec Bearer. Utilisé par le back-office et les formulaires connectés
// (commentaires lecteur). Aucune donnée simulée.
// =====================================================================
import type { Session } from "./types";

const CLE_SESSION = "d30_session";
const CLE_TOKEN = "d30_token";

export type { Session };

export function getSession(): Session | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(CLE_SESSION);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function getToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(CLE_TOKEN);
}

export function setSession(session: Session, token: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(CLE_SESSION, JSON.stringify(session));
    localStorage.setItem(CLE_TOKEN, token);
  } catch { /* quota */ }
}

export function clearSession(): void {
  if (typeof window === "undefined") return;
  localStorage.removeItem(CLE_SESSION);
  localStorage.removeItem(CLE_TOKEN);
}

/** Échec de session : nettoyage + redirection connexion. */
export function perdreSession(versAdmin = true): void {
  clearSession();
  if (typeof window !== "undefined") {
    const cible = versAdmin ? "/admin/connexion" : "/connexion";
    window.location.assign(cible);
  }
}

export type ReponseAPI<T> = { ok: true; corps: T } | { ok: false; statut: number; message: string };

/**
 * Appel d'une API avec le JWT courant.
 * -401 : une tentative de rafraîchissement n'est pas possible sans
 *   refresh_token GoTrue stocké → session perdue, redirection.
 * - erreurs : message serveur exploitable.
 */
export async function appelAPI<T = unknown>(
  url: string,
  options: { method?: string; corps?: unknown } = {},
  redirection = true,
): Promise<ReponseAPI<T>> {
  const headers: Record<string, string> = { "content-type": "application/json" };
  const token = getToken();
  if (token) headers.authorization = `Bearer ${token}`;

  try {
    const r = await fetch(url, {
      method: options.method ?? (options.corps !== undefined ? "POST" : "GET"),
      headers,
      body: options.corps !== undefined ? JSON.stringify(options.corps) : undefined,
    });
    if (r.status === 401) {
      if (redirection) perdreSession(url.startsWith("/api/auth") ? false : true);
      return { ok: false, statut: 401, message: "Session expirée" };
    }
    const corps = await r.json().catch(() => ({}));
    if (!r.ok) {
      const message =
        typeof (corps as { erreur?: string }).erreur === "string"
          ? ((corps as { erreur: string }).erreur as string)
          : `Erreur ${r.status}`;
      return { ok: false, statut: r.status, message };
    }
    return { ok: true, corps: corps as T };
  } catch {
    return { ok: false, statut: 0, message: "Réseau indisponible" };
  }
}

/** Rôle de l'utilisateur courant (null si déconnecté). */
export function roleCourant(): Session["role"] | null {
  return getSession()?.role ?? null;
}

/** Lecture de session via le serveur (vérifie que le JWT est valide). */
export async function verifierSession(): Promise<Session | null> {
  const r = await appelAPI<{ session: Session }>("/api/auth/session", {}, false);
  return r.ok ? r.corps.session : null;
}
