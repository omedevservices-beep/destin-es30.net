// =====================================================================
// Authentification — deux modes (voir README « Authentification ») :
//   · AUTH_MODE=goTrue (production) : GoTrue Supabase
//     (signIn password, recover, refresh) — aucun mot de passe ne
//     transite par nos tables.
//   · AUTH_MODE=local (défaut hors prod, tests, e2e) : vérification
//     scrypt contre public.comptes_locaux + JWT HS256 signés par
//     SUPABASE_JWT_SECRET (mêmes revendications que GoTrue).
// =====================================================================
import { randomBytes, scryptSync, timingSafeEqual, createHash } from "node:crypto";
import { SignJWT, decodeJwt } from "jose";
import { avecRole } from "./db";

export type SessionProfil = {
  id: string;
  nom_complet: string;
  email: string;
  role: string;
  actif: boolean;
  banni: boolean;
};

export function modeAuth(): "goTrue" | "local" {
  const explicite = process.env.AUTH_MODE;
  if (explicite === "goTrue" || explicite === "local") return explicite;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
  return url.includes("supabase.co") ? "goTrue" : "local";
}

/* ---------------- hachage scrypt (mode local) ---------------- */

export function hashMdp(motDePasse: string): string {
  const sel = randomBytes(16);
  const derive = scryptSync(motDePasse, sel, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sel.toString("hex")}$${derive.toString("hex")}`;
}

export function verifMdp(motDePasse: string, hash: string): boolean {
  const parties = hash.split("$");
  if (parties.length !== 3 || parties[0] !== "scrypt") return false;
  const sel = Buffer.from(parties[1], "hex");
  const attendu = Buffer.from(parties[2], "hex");
  const derive = scryptSync(motDePasse, sel, attendu.length, { N: 16384, r: 8, p: 1 });
  return derive.length === attendu.length && timingSafeEqual(derive, attendu);
}

export function hashJeton(jeton: string): string {
  return createHash("sha256").update(jeton).digest("hex");
}

/* ---------------- profils ---------------- */

/** Profil (RLS service) — null si inexistant. */
export async function profilDe(sub: string): Promise<SessionProfil | null> {
  const lignes = await avecRole({ role: "service_role" }, (c) =>
    c.query<SessionProfil>(
      `SELECT id, nom_complet, email, role, actif, banni FROM profiles WHERE id = $1`,
      [sub],
    ),
  );
  return lignes.rows[0] ?? null;
}

/* ---------------- jetons ---------------- */

/** JWT local (HS256,24 h) — même forme que GoTrue pour notre API. */
export async function minerJWT(sub: string): Promise<string> {
  const secret = process.env.SUPABASE_JWT_SECRET;
  if (!secret) throw new Error("SUPABASE_JWT_SECRET manquant — voir .env.example");
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(new TextEncoder().encode(secret));
}

/* ---------------- GoTrue (production) ---------------- */

function clesGoTrue(): { url: string; anon: string } {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) throw new Error("NEXT_PUBLIC_SUPABASE_URL / ANON_KEY manquants");
  return { url, anon };
}

async function gotrue(chemin: string, corps: unknown, cle?: string): Promise<Response> {
  const { url, anon } = clesGoTrue();
  return fetch(`${url}/auth/v1/${chemin}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      apikey: anon,
      ...(cle ? { Authorization: `Bearer ${cle}` } : {}),
    },
    body: JSON.stringify(corps),
  });
}

export type ReponseConnexion = {
  token: string;
  refresh_token?: string;
  session: SessionProfil;
};

type Inscription = { token?: string; id?: string; confirmationRequise?: boolean };

/** Connexion : GoTrue (prod) ou comptes_locaux (local/tests). */
export async function connecter(email: string, motDePasse: string): Promise<ReponseConnexion> {
  if (modeAuth() === "goTrue") {
    const r = await gotrue("token?grant_type=password", { email, password: motDePasse });
    if (!r.ok) throw Object.assign(new Error("Identifiants incorrects"), { status: 401 });
    const corps = (await r.json()) as { access_token: string; refresh_token?: string };
    const sub = decodeJwt(corps.access_token).sub;
    if (!sub) throw Object.assign(new Error("Identifiants incorrects"), { status: 401 });
    const profil = await profilDe(sub);
    if (!profil) throw Object.assign(new Error("Profil introuvable"), { status: 403 });
    if (!profil.actif)
      throw Object.assign(new Error("Compte désactivé — contactez la direction"), { status: 403 });
    if (profil.banni)
      throw Object.assign(new Error("Compte banni — la modération a suspendu vos droits"), { status: 403 });
    return { token: corps.access_token, refresh_token: corps.refresh_token, session: profil };
  }

  const lignes = await avecRole({ role: "service_role" }, (c) =>
    c.query<{ id: string; mot_de_passe_hash: string }>(
      `SELECT id, mot_de_passe_hash FROM comptes_locaux WHERE lower(email) = lower($1)`,
      [email],
    ),
  );
  const compte = lignes.rows[0];
  if (!compte || !verifMdp(motDePasse, compte.mot_de_passe_hash))
    throw Object.assign(new Error("Identifiants incorrects"), { status: 401 });

  const profil = await profilDe(compte.id);
  if (!profil) throw Object.assign(new Error("Profil introuvable"), { status: 403 });
  if (!profil.actif)
    throw Object.assign(new Error("Compte désactivé — contactez la direction"), { status: 403 });
  if (profil.banni)
    throw Object.assign(new Error("Compte banni — la modération a suspendu vos droits"), { status: 403 });

  return { token: await minerJWT(compte.id), session: profil };
}

/** Réinitialisation du mot de passe : e-mail envoyé (GoTrue) ou
 *  jeton créé (local, sans SMTP — jeton renvoyé hors production). */
export async function demanderReinitialisation(email: string): Promise<{ jeton?: string }> {
  if (modeAuth() === "goTrue") {
    const { url, anon } = clesGoTrue();
    const r = await fetch(`${url}/auth/v1/recover`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: anon },
      body: JSON.stringify({ email }),
    });
    if (!r.ok && r.status !== 422) {
      //422 = e-mail inconnu chez GoTrue : réponse générique quand même
      throw Object.assign(new Error("Envoi impossible"), { status: 502 });
    }
    return {};
  }

  const lignes = await avecRole({ role: "service_role" }, (c) =>
    c.query<{ id: string }>(`SELECT id FROM comptes_locaux WHERE lower(email) = lower($1)`, [email]),
  );
  if (lignes.rows.length === 0) return {}; // pas d'énumération de comptes

  const jeton = randomBytes(24).toString("hex");
  await avecRole({ role: "service_role" }, (c) =>
    c.query(
      `INSERT INTO reinitialisations (utilisateur_id, jeton_hash, expire_le)
       VALUES ($1, $2, now() + interval '1 hour')`,
      [lignes.rows[0].id, hashJeton(jeton)],
    ),
  );
  // Mode local sans SMTP : le jeton est renvoyé uniquement hors prod
  // (tests, e2e, développement). En production, GoTrue gère l'e-mail.
  return process.env.NODE_ENV === "production" ? {} : { jeton };
}

/** Validation d'un jeton + nouveau mot de passe.
 *  goTrue : conforme à la documentation Supabase Auth —
 *  POST /auth/v1/verify avec token_hash (lien) OU e-mail + code, puis
 *  PUT /auth/v1/user avec la session renvoyée (PUT, pas PATCH). */
export async function reinitialiserMdp(
  jeton: string,
  motDePasse: string,
  email?: string,
): Promise<void> {
  if (modeAuth() === "goTrue") {
    const { url, anon } = clesGoTrue();
    const corpsVerify =
      /^\d{6}$/.test(jeton) && email
        ? { type: "recovery", email, code: jeton }
        : { type: "recovery", token_hash: jeton };
    const r = await fetch(`${url}/auth/v1/verify`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: anon },
      body: JSON.stringify(corpsVerify),
    });
    if (!r.ok) throw Object.assign(new Error("Jeton invalide ou expiré"), { status: 400 });
    const corps = (await r.json()) as { access_token?: string };
    if (!corps.access_token)
      throw Object.assign(new Error("Jeton invalide ou expiré"), { status: 400 });
    const maj = await fetch(`${url}/auth/v1/user`, {
      method: "PUT", // la doc Supabase Auth : PUT /auth/v1/user
      headers: {
        "content-type": "application/json",
        apikey: anon,
        Authorization: `Bearer ${corps.access_token}`,
      },
      body: JSON.stringify({ password: motDePasse }),
    });
    if (!maj.ok) throw Object.assign(new Error("Réinitialisation impossible"), { status: 400 });
    return;
  }

  const trouve = await avecRole({ role: "service_role" }, (c) =>
    c.query<{ id: string; utilisateur_id: string }>(
      `SELECT id, utilisateur_id FROM reinitialisations
        WHERE jeton_hash = $1 AND utilise_le IS NULL AND expire_le > now()`,
      [hashJeton(jeton)],
    ),
  );
  if (trouve.rows.length === 0)
    throw Object.assign(new Error("Jeton invalide ou expiré"), { status: 400 });

  await avecRole({ role: "service_role" }, async (c) => {
    await c.query(
      `UPDATE comptes_locaux SET mot_de_passe_hash = $2 WHERE id = $1`,
      [trouve.rows[0].utilisateur_id, hashMdp(motDePasse)],
    );
    await c.query(`UPDATE reinitialisations SET utilise_le = now() WHERE id = $1`, [
      trouve.rows[0].id,
    ]);
  });
}

/** Inscription lecteur (commentaires) : compte + profil (rôle lecteur). */
export async function inscrireLecteur(
  email: string,
  motDePasse: string,
  nomComplet: string,
): Promise<Inscription> {
  if (modeAuth() === "goTrue") {
    const { url, anon } = clesGoTrue();
    const r = await fetch(`${url}/auth/v1/signup`, {
      method: "POST",
      headers: { "content-type": "application/json", apikey: anon },
      body: JSON.stringify({ email, password: motDePasse, data: { nom_complet: nomComplet } }),
    });
    if (!r.ok) {
      const texte = await r.text();
      if (texte.includes("already") || texte.includes("exists"))
        throw Object.assign(new Error("Un compte existe déjà avec cet e-mail"), { status: 409 });
      throw Object.assign(new Error("Inscription impossible"), { status: 400 });
    }
    const corps = (await r.json()) as {
      access_token?: string;
      session?: { access_token?: string };
      confirmation_required?: boolean;
    };
    const token = corps.access_token ?? corps.session?.access_token;
    if (!token) return { confirmationRequise: true };
    const sub = decodeJwt(token).sub;
    if (sub) await creerProfilLecteur(sub, email, nomComplet);
    return { token, id: sub };
  }

  const existant = await avecRole({ role: "service_role" }, (c) =>
    c.query(`SELECT 1 FROM comptes_locaux WHERE lower(email) = lower($1)`, [email]),
  );
  if (existant.rows.length > 0)
    throw Object.assign(new Error("Un compte existe déjà avec cet e-mail"), { status: 409 });

  const id = await avecRole({ role: "service_role" }, async (c) => {
    const u = await c.query<{ id: string }>(
      `INSERT INTO auth.users (email) VALUES (lower($1)) RETURNING id`,
      [email],
    );
    const uid = u.rows[0].id;
    await c.query(`INSERT INTO comptes_locaux (id, email, mot_de_passe_hash) VALUES ($1, $2, $3)`, [
      uid,
      email,
      hashMdp(motDePasse),
    ]);
    return uid;
  });
  await creerProfilLecteur(id, email, nomComplet);
  return { token: await minerJWT(id), id };
}

async function creerProfilLecteur(sub: string, email: string, nomComplet: string): Promise<void> {
  // Le trigger d'inscription (migration0019) a pu créer le profil en
  // premier (confirmation e-mail) : on upsert le nom/l'e-mail réels.
  await avecRole({ role: "service_role" }, (c) =>
    c.query(
      `INSERT INTO profiles (id, email, nom_complet, role, actif)
       VALUES ($1, lower($2), $3, 'lecteur', true)
       ON CONFLICT (id) DO UPDATE
         SET nom_complet = EXCLUDED.nom_complet,
             email = EXCLUDED.email
       WHERE profiles.role = 'lecteur'`,
      [sub, email, nomComplet],
    ),
  );
}
