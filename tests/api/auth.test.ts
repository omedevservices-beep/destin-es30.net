// =====================================================================
// INTÉGRATION API — authentification (mode local) :
//   · connexion : JWT réel + profil ; mauvais mdp / inactif / banni
//   · session : Bearer valide → profil ; sans jeton →401
//   · mot de passe oublié : jeton (dev) puis réinitialisation +
//     connexion avec le nouveau mot de passe ; jeton réutilisé →400
//   · inscription lecteur → profil rôle lecteur
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { POST as connexionPOST } from "../../src/app/api/auth/connexion/route";
import { GET as sessionGET } from "../../src/app/api/auth/session/route";
import { POST as oubliePOST } from "../../src/app/api/auth/oubli/route";
import { POST as reinitPOST } from "../../src/app/api/auth/reinitialiser/route";
import { POST as inscriptionPOST } from "../../src/app/api/auth/inscription/route";
import { superQ } from "../helpers/db";
import { creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";
process.env.AUTH_MODE = "local";

const DB = "destinees30_test";
const MDP = "MotDePasse123";

function requete(methode: string, url: string, opts: { token?: string; corps?: unknown } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API auth — connexion locale", () => {
  let cast: Cast;

  beforeAll(async () => {
    cast = await creerCast(DB);
    await superQ(DB, `DELETE FROM rate_limits WHERE route = 'connexion'`);
  });

  it("connexion valide → token + session ; mauvais mot de passe →401", async () => {
    const ok = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.dg.email, mot_de_passe: MDP },
      }),
    );
    expect(ok.status).toBe(200);
    const corps = await ok.json();
    expect(typeof corps.token).toBe("string");
    expect(corps.session.role).toBe("directeur_general");
    expect(corps.session.email).toBe(cast.dg.email);
    expect(corps.mode).toBe("local");

    const ko = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.dg.email, mot_de_passe: "faux-mot-de-passe" },
      }),
    );
    expect(ko.status).toBe(401);
  });

  it("compte inactif →403 ; compte banni →403", async () => {
    const inactif = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.inactif.email, mot_de_passe: MDP },
      }),
    );
    expect(inactif.status).toBe(403);

    const banni = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.lecteurBanni.email, mot_de_passe: MDP },
      }),
    );
    expect(banni.status).toBe(403);
  });

  it("session : Bearer valide → profil ; sans jeton →401", async () => {
    const connexion = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.j1.email, mot_de_passe: MDP },
      }),
    );
    const { token } = await connexion.json();

    const ok = await sessionGET(requete("GET", "/api/auth/session", { token }));
    expect(ok.status).toBe(200);
    expect((await ok.json()).session.role).toBe("journaliste");

    const sans = await sessionGET(requete("GET", "/api/auth/session"));
    expect(sans.status).toBe(401);
  });
});

describe("API auth — réinitialisation du mot de passe", () => {
  let cast: Cast;

  beforeAll(async () => {
    cast = await creerCast(DB);
    await superQ(DB, `DELETE FROM rate_limits WHERE route IN ('mot_de_passe_oublie', 'connexion')`);
    await superQ(DB, `DELETE FROM reinitialisations`);
  });

  it("oubli → jeton (dev) ; réinitialisation → nouveau mdp fonctionne, ancien refusé ; jeton réutilisé →400", async () => {
    const oublie = await oubliePOST(
      requete("POST", "/api/auth/oubli", { corps: { email: cast.rec.email } }),
    );
    expect(oublie.status).toBe(200);
    const corps = await oublie.json();
    expect(corps.ok).toBe(true);
    expect(typeof corps.jeton).toBe("string"); // mode local hors production

    const reinit = await reinitPOST(
      requete("POST", "/api/auth/reinitialiser", {
        corps: { jeton: corps.jeton, mot_de_passe: "NouveauMotDePasse9" },
      }),
    );
    expect(reinit.status).toBe(200);

    const ancien = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.rec.email, mot_de_passe: MDP },
      }),
    );
    expect(ancien.status).toBe(401);

    const nouveau = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email: cast.rec.email, mot_de_passe: "NouveauMotDePasse9" },
      }),
    );
    expect(nouveau.status).toBe(200);

    const rejoue = await reinitPOST(
      requete("POST", "/api/auth/reinitialiser", {
        corps: { jeton: corps.jeton, mot_de_passe: "EncoreUnAutre99" },
      }),
    );
    expect(rejoue.status).toBe(400);
  });

  it("e-mail inconnu → réponse générique sans jeton (pas d'énumération)", async () => {
    const r = await oubliePOST(
      requete("POST", "/api/auth/oubli", { corps: { email: "personne@inconnu.test" } }),
    );
    expect(r.status).toBe(200);
    const corps = await r.json();
    expect(corps.ok).toBe(true);
    expect(corps.jeton).toBeUndefined();
  });

  it("jeton invalide →400", async () => {
    const r = await reinitPOST(
      requete("POST", "/api/auth/reinitialiser", {
        corps: { jeton: "a".repeat(48), mot_de_passe: "MotDePasse99" },
      }),
    );
    expect(r.status).toBe(400);
  });
});

describe("API auth — inscription lecteur", () => {
  const email = `lecteur-${Date.now()}@test.local`;

  beforeAll(async () => {
    await superQ(DB, `DELETE FROM rate_limits WHERE route = 'connexion'`);
  });

  it("inscription →201 + connexion possible + profil lecteur", async () => {
    const r = await inscriptionPOST(
      requete("POST", "/api/auth/inscription", {
        corps: { email, mot_de_passe: "LecteurMdp123", nom_complet: "Lecteur Inscription" },
      }),
    );
    expect(r.status).toBe(201);
    const corps = await r.json();
    expect(typeof corps.token).toBe("string");
    expect(corps.session.role).toBe("lecteur");

    const profil = await superQ<{ role: string }>(
      DB,
      `SELECT role FROM profiles WHERE lower(email) = lower($1)`,
      [email],
    );
    expect(profil[0].role).toBe("lecteur");

    const connexion = await connexionPOST(
      requete("POST", "/api/auth/connexion", {
        corps: { email, mot_de_passe: "LecteurMdp123" },
      }),
    );
    expect(connexion.status).toBe(200);
  });

  it("double inscription →409", async () => {
    const r = await inscriptionPOST(
      requete("POST", "/api/auth/inscription", {
        corps: { email, mot_de_passe: "LecteurMdp123", nom_complet: "Doublon" },
      }),
    );
    expect(r.status).toBe(409);
  });

  it("mot de passe trop court →400", async () => {
    const r = await inscriptionPOST(
      requete("POST", "/api/auth/inscription", {
        corps: { email: `court-${Date.now()}@test.local`, mot_de_passe: "court", nom_complet: "X Y" },
      }),
    );
    expect(r.status).toBe(400);
  });
});
