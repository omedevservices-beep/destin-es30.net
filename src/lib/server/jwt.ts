// =====================================================================
// Lecture et vérification des JWT Supabase (header Authorization).
// Deux modes (le type de clés du projet est vérifié à l'installation —
// voir README « Type de clés JWT ») :
//   · SUPABASE_JWT_JWKS_URL renseigné → clés ASYMÉTRIQUES
//     (RS256/ES256, JWKS /.well-known/jwks.json du projet)
//   · sinon → secret partagé HS256 (SUPABASE_JWT_SECRET)
// Aucun des deux ne quitte jamais le serveur.
// =====================================================================
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type Session = {
  /** auth.uid() — identifiant du profil */
  sub: string;
  /** role Supabase : "authenticated" pour un utilisateur connecté */
  role: string;
};

type Verificateur = { cle: Uint8Array | JWTVerifyGetKey; algorithmes: string[] };

/** Cache JWKS par URL (une seule instance de fetch par projet). */
const jwksParUrl = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function verificateur(): Verificateur {
  const urlJwks = process.env.SUPABASE_JWT_JWKS_URL;
  if (urlJwks) {
    let jwks = jwksParUrl.get(urlJwks);
    if (!jwks) {
      jwks = createRemoteJWKSet(new URL(urlJwks));
      jwksParUrl.set(urlJwks, jwks);
    }
    return { cle: jwks, algorithmes: ["RS256", "ES256"] };
  }

  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) throw new Error("SUPABASE_JWT_SECRET manquant — voir .env.example");
  return { cle: new TextEncoder().encode(secret), algorithmes: ["HS256"] };
}

/**
 * Extrait et vérifie le JWT porté par la requête.
 * Retourne null si absent ou invalide → la requête sera traitée en anon.
 */
export async function lireJWT(requete: Request): Promise<Session | null> {
  const header = requete.headers.get("authorization");
  if (!header?.startsWith("Bearer ")) return null;
  try {
    const { cle, algorithmes } = verificateur();
    const { payload } = await jwtVerify(header.slice(7), cle, { algorithms: algorithmes });
    if (typeof payload.sub !== "string" || payload.sub.length === 0) return null;
    return { sub: payload.sub, role: typeof payload.role === "string" ? payload.role : "authenticated" };
  } catch {
    return null;
  }
}

/** Session exigée : renvoie la session ou lève une erreur401. */
export async function sessionExigee(requete: Request): Promise<Session> {
  const s = await lireJWT(requete);
  if (!s) {
    throw Object.assign(new Error("Authentification requise"), { status: 401 });
  }
  return s;
}
