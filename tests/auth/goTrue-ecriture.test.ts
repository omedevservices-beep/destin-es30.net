// =====================================================================
// REVUE v2 — points5 +6 : mode goTrue vérifié contre un MOCK du
// contrat HTTP documenté Supabase Auth (POST /auth/v1/…, PUT
// /auth/v1/user, vérification par token_hash OU e-mail + code).
//   · point5 : réinitialisation mot de passe — verify puis MISE À JOUR
//     par PUT /auth/v1/user (la doc impose PUT ; PATCH échoue).
//   · point6 : inscription avec confirmation e-mail → le profil lecteur
//     existe DÈS la création du compte (trigger auth.users) → la
//     connexion après confirmation trouve son profil.
// Le mock rejette tout corps/verbe hors-doc : le test échoue tant que
// le code ne suit pas la documentation.
// =====================================================================
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { randomBytes } from "node:crypto";
import { SignJWT } from "jose";
import { Client } from "pg";
import {
  connecter,
  demanderReinitialisation,
  inscrireLecteur,
  profilDe,
  reinitialiserMdp,
} from "../../src/lib/server/auth";

const DB = "destinees30_test";
const SECRET = "test-jwt-secret-gotrue";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";

type Utilisateur = {
  id: string;
  email: string;
  motDePasse: string;
  meta: Record<string, string>;
  confirme: boolean;
  tokenHash?: string;
  code?: string;
};

let serveur: Server;
let port = 0;
const utilisateurs = new Map<string, Utilisateur>();
const journal: { methode: string; chemin: string; corps: unknown; authorization?: string }[] = [];

async function jwt(sub: string): Promise<string> {
  return await new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(SECRET));
}

function reponse(res: import("node:http").ServerResponse, statut: number, corps: unknown) {
  res.writeHead(statut, { "content-type": "application/json" });
  res.end(JSON.stringify(corps));
}

/** Mock GoTrue conforme à la doc Supabase Auth (références du point5). */
function demarrerMock(): Promise<number> {
  return new Promise((resolve) => {
    serveur = createServer((req, res) => {
      let brut = "";
      req.on("data", (c) => (brut += c));
      req.on("end", async () => {
        const chemin = req.url ?? "";
        const corps = brut ? JSON.parse(brut) : {};
        journal.push({
          methode: req.method ?? "",
          chemin,
          corps,
          authorization: req.headers.authorization,
        });

        // POST /auth/v1/signup — crée le compte SANS le confirmer
        // (confirmation e-mail active) et insère auth.users comme le
        // ferait GoTrue (même base).
        if (req.method === "POST" && chemin.startsWith("/auth/v1/signup")) {
          const email = String(corps.email).toLowerCase();
          const id = randomBytes(16).toString("hex").replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/, "$1-$2-$3-$4-$5");
          const u: Utilisateur = {
            id,
            email,
            motDePasse: corps.password,
            meta: corps.data ?? {},
            confirme: false,
          };
          utilisateurs.set(email, u);
          const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
          await c.connect();
          try {
            await c.query(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, $2, $3)`, [
              id,
              email,
              JSON.stringify(u.meta),
            ]);
          } finally {
            await c.end();
          }
          // mailer_autoconfirm=false (hosted par défaut) : pas de session.
          return reponse(res, 200, { id, confirmation_required: true });
        }

        // POST /auth/v1/token?grant_type=password
        if (req.method === "POST" && chemin.startsWith("/auth/v1/token")) {
          const u = utilisateurs.get(String(corps.email).toLowerCase());
          if (!u || u.motDePasse !== corps.password || !u.confirme) {
            return reponse(res, 400, { error: "invalid_grant", error_description: "Invalid login credentials" });
          }
          return reponse(res, 200, {
            access_token: await jwt(u.id),
            refresh_token: randomBytes(16).toString("hex"),
            user: { id: u.id, email: u.email },
          });
        }

        // POST /auth/v1/recover — émet un token_hash (lien) OU un code
        // à6 chiffres selon le template choisi.
        if (req.method === "POST" && chemin.startsWith("/auth/v1/recover")) {
          const u = utilisateurs.get(String(corps.email).toLowerCase());
          if (u) {
            u.tokenHash = randomBytes(32).toString("hex");
            u.code = String(Math.floor(100000 + Math.random() * 900000));
          }
          return reponse(res, 200, {});
        }

        // POST /auth/v1/verify — accepte UNIQUEMENT token_hash ou
        // e-mail + code (documentation Supabase Auth).
        if (req.method === "POST" && chemin.startsWith("/auth/v1/verify")) {
          let trouve: Utilisateur | undefined;
          if (corps.type === "recovery" && typeof corps.token_hash === "string") {
            trouve = [...utilisateurs.values()].find((u) => u.tokenHash === corps.token_hash);
          } else if (corps.type === "recovery" && corps.email && corps.code) {
            trouve = utilisateurs.get(String(corps.email).toLowerCase());
            if (trouve && trouve.code !== String(corps.code)) trouve = undefined;
          }
          if (!trouve) return reponse(res, 400, { error: "validation_failed", message: "OTP expired" });
          return reponse(res, 200, {
            access_token: await jwt(trouve.id),
            refresh_token: randomBytes(16).toString("hex"),
            user: { id: trouve.id, email: trouve.email },
          });
        }

        // PUT /auth/v1/user — mise à jour du compte courant (doc :
        // PUT, avec le token de session renvoyé par /verify). PATCH
        // n'existe pas →405.
        if (chemin.startsWith("/auth/v1/user")) {
          if (req.method !== "PUT") {
            return reponse(res, 405, { error: "method_not_allowed", message: "Use PUT /auth/v1/user" });
          }
          const bearer = (req.headers.authorization ?? "").replace(/^Bearer /, "");
          // le bearer est un JWT signé par la mock : on lit le sub
          const payload = JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString("utf8")) as {
            sub: string;
          };
          const cible = [...utilisateurs.values()].find((x) => x.id === payload.sub);
          if (!cible) return reponse(res, 401, { error: "bad_jwt" });
          if (typeof corps.password === "string") cible.motDePasse = corps.password;
          return reponse(res, 200, { user: { id: cible.id, email: cible.email } });
        }

        return reponse(res, 404, { error: "not_found", chemin });
      });
    });
    serveur.listen(0, "127.0.0.1", () => {
      const adresse = serveur.address();
      port = typeof adresse === "object" && adresse ? adresse.port : 0;
      resolve(port);
    });
  });
}

async function sql(requete: string, params: unknown[] = []): Promise<void> {
  const c = new Client({ host: "127.0.0.1", port: 5433, user: "postgres", database: DB });
  await c.connect();
  try {
    await c.query(requete, params);
  } finally {
    await c.end();
  }
}

const EMAIL = "piste-gotrue@test.local";

describe("goTrue — flux documentés (revue v2, points5 +6)", () => {
  beforeAll(async () => {
    process.env.AUTH_MODE = "goTrue";
    process.env.SUPABASE_JWT_SECRET = SECRET;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    await sql(`DELETE FROM profiles WHERE email = $1`, [EMAIL]);
    await sql(`DELETE FROM comptes_locaux WHERE email = $1`, [EMAIL]);
    await sql(`DELETE FROM auth.users WHERE email = $1`, [EMAIL]);
    await demarrerMock();
    process.env.NEXT_PUBLIC_SUPABASE_URL = `http://127.0.0.1:${port}`;
  });

  afterAll(async () => {
    await new Promise<void>((r) => serveur.close(() => r()));
    await sql(`DELETE FROM profiles WHERE email = $1`, [EMAIL]);
    await sql(`DELETE FROM auth.users WHERE email = $1`, [EMAIL]);
    delete process.env.AUTH_MODE;
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  });

  it("point5 : réinitialisation = verify (token_hash) puis PUT /auth/v1/user", async () => {
    //1. création d'un compte confirmé directement (hors test6)
    utilisateurs.set(EMAIL, {
      id: "11111111-2222-3333-4444-555555555555",
      email: EMAIL,
      motDePasse: "AncienMotDePasse1",
      meta: {},
      confirme: true,
    });
    await sql(`INSERT INTO auth.users (id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [
      "11111111-2222-3333-4444-555555555555",
      EMAIL,
    ]);

    await demanderReinitialisation(EMAIL);
    const hash = utilisateurs.get(EMAIL)!.tokenHash;
    expect(hash).toBeTruthy();

    await reinitialiserMdp(hash!, "NouveauMotDePasse1");

    const verify = journal.find((j) => j.chemin.includes("/auth/v1/verify"));
    expect(verify).toBeTruthy();
    expect(verify!.corps).toMatchObject({ type: "recovery", token_hash: hash });
    expect((verify!.corps as Record<string, unknown>).token).toBeUndefined(); // hors-doc refusé

    const maj = journal.filter((j) => j.chemin.startsWith("/auth/v1/user")).at(-1);
    expect(maj).toBeTruthy();
    expect(maj!.methode).toBe("PUT"); // la doc impose PUT (PATCH →405)
    expect((maj!.corps as { password?: string }).password).toBe("NouveauMotDePasse1");
    expect(utilisateurs.get(EMAIL)!.motDePasse).toBe("NouveauMotDePasse1");

    // la connexion avec le nouveau mot de passe fonctionne
    const session = await connecter(EMAIL, "NouveauMotDePasse1");
    expect(session.session.id).toBe("11111111-2222-3333-4444-555555555555");
  });

  it("point5 : variante e-mail + code (verify {email, code}) puis PUT", async () => {
    const hash = utilisateurs.get(EMAIL)!.tokenHash!;
    const code = utilisateurs.get(EMAIL)!.code!;
    journal.length = 0;
    await reinitialiserMdp(code, "DeuxiemeMotDePasse2", EMAIL);
    const verify = journal.find((j) => j.chemin.includes("/auth/v1/verify"));
    expect(verify!.corps).toMatchObject({ type: "recovery", email: EMAIL, code });
    const maj = journal.filter((j) => j.chemin.startsWith("/auth/v1/user")).at(-1);
    expect(maj!.methode).toBe("PUT");
    expect(utilisateurs.get(EMAIL)!.motDePasse).toBe("DeuxiemeMotDePasse2");
    void hash;
    const session = await connecter(EMAIL, "DeuxiemeMotDePasse2");
    expect(session.session.email).toBe(EMAIL);
  });

  it("point6 : inscription avec confirmation e-mail → profil lecteur → connexion", async () => {
    const emailLecteur = `${EMAIL}-confirm`;
    const resultat = await inscrireLecteur(emailLecteur, "MotDePasse123", "Piste Confirmee");
    // confirmation e-mail active : pas de session à l'inscription
    expect(resultat.confirmationRequise).toBe(true);

    // Le compte existe chez GoTrue (auth.users inséré par la mock) :
    // le trigger a POSÉ le profil lecteur AVANT toute confirmation.
    const u = utilisateurs.get(emailLecteur)!;
    const profilAvant = await profilDe(u.id);
    expect(profilAvant).not.toBeNull();
    expect(profilAvant!.role).toBe("lecteur");
    expect(profilAvant!.nom_complet).toBe("Piste Confirmee");

    // Confirmation e-mail (le user clique sur le lien).
    u.confirme = true;
    await sql(`UPDATE auth.users SET email_confirmed_at = now() WHERE id = $1`, [u.id]);

    // Connexion : le profil est trouvé (avant la correction, « Profil
    // introuvable »403 car le profil n'était créé qu'après connexion).
    const session = await connecter(emailLecteur, "MotDePasse123");
    expect(session.session.id).toBe(u.id);
    expect(session.session.role).toBe("lecteur");
    expect(session.session.nom_complet).toBe("Piste Confirmee");
  });
});
