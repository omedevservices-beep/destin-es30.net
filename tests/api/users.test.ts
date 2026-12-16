// =====================================================================
// INTÉGRATION API — F-40 « gestion des comptes » (0013) :
//   · invitation (DG seulement) → jeton72 h
//   · acceptation par l'invité (auth.uid()) → création du profil
//   · désactivation / réactivation (DG + motif)
//   · changement de rôle (DG, unicité du DG protégée)
// Chaque écriture est journalisée dans audit_logs.
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT } from "jose";
import { POST as inviterPOST } from "../../src/app/api/users/inviter/route";
import { POST as accepterPOST } from "../../src/app/api/invitations/accepter/route";
import { PATCH as userPATCH } from "../../src/app/api/users/[id]/route";
import { superQ } from "../helpers/db";
import { creerCast, type Cast } from "../helpers/fixtures";

process.env.DATABASE_URL = "postgres://postgres@127.0.0.1:5433/destinees30_test";
process.env.SUPABASE_JWT_SECRET = "test-jwt-secret-api";

const DB = "destinees30_test";

async function jeton(sub: string): Promise<string> {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode("test-jwt-secret-api"));
}

function requete(methode: string, url: string, opts: { token?: string; corps?: unknown } = {}): Request {
  const headers = new Headers({ "content-type": "application/json" });
  if (opts.token) headers.set("authorization", `Bearer ${opts.token}`);
  return new Request(`http://test.local${url}`, {
    method: methode,
    headers,
    body: opts.corps !== undefined ? JSON.stringify(opts.corps) : undefined,
  });
}

describe("API gestion des comptes (F-40)", () => {
  let cast: Cast;
  let tokDG: string;
  let tokJ1: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    tokDG = await jeton(cast.dg.id);
    tokJ1 = await jeton(cast.j1.id);
  });

  it("invitation : DG →201 + jeton ; journaliste →403 ; anonyme →401 ; e-mail invalide →400", async () => {
    const ok = await inviterPOST(
      requete("POST", "/api/users/inviter", {
        token: tokDG,
        corps: { email: "invitee@test.local", role: "journaliste", nom: "Invitée Test" },
      }),
    );
    expect(ok.status).toBe(201);
    const corps = await ok.json();
    expect(corps.jeton).toMatch(/^[0-9a-f]{40,128}$/);

    expect(
      (
        await inviterPOST(
          requete("POST", "/api/users/inviter", { token: tokJ1, corps: { email: "x@test.local" } }),
        )
      ).status,
    ).toBe(403);
    expect((await inviterPOST(requete("POST", "/api/users/inviter", { corps: { email: "x@test.local" } }))).status).toBe(401);
    expect(
      (
        await inviterPOST(
          requete("POST", "/api/users/inviter", { token: tokDG, corps: { email: "pas-un-email" } }),
        )
      ).status,
    ).toBe(400);

    // e-mail déjà pourvu d'un compte →409
    const doublon = await inviterPOST(
      requete("POST", "/api/users/inviter", { token: tokDG, corps: { email: "dg@test.local" } }),
    );
    expect(doublon.status).toBe(409);

    // audit journalisé
    const aud = await superQ(
      DB,
      `SELECT 1 AS x FROM audit_logs WHERE action = 'invitation' AND cible_id = 'invitee@test.local'`,
    );
    expect(aud).toHaveLength(1);
  });

  it("acceptation : profil créé avec le rôle demandé (journaliste) ; jeton expiré/invalide refusé", async () => {
    const inv = await inviterPOST(
      requete("POST", "/api/users/inviter", {
        token: tokDG,
        corps: { email: "nouvelle-voix@test.local", role: "moderateur" },
      }),
    );
    const jetonInv = (await inv.json()).jeton as string;

    // simulation de l'inscription Supabase Auth de l'invité
    const u = await superQ<{ id: string }>(
      DB,
      `INSERT INTO auth.users (email) VALUES ('nouvelle-voix@test.local') RETURNING id`,
    );
    const tokInvite = await jeton(u[0].id);

    const anon = await accepterPOST(
      requete("POST", "/api/invitations/accepter", { corps: { jeton: jetonInv } }),
    );
    expect(anon.status).toBe(401);

    const ok = await accepterPOST(
      requete("POST", "/api/invitations/accepter", { token: tokInvite, corps: { jeton: jetonInv } }),
    );
    expect(ok.status).toBe(200);
    expect((await ok.json()).profil.id).toBe(u[0].id);

    const profil = await superQ<{ role: string; actif: boolean; email: string }>(
      DB,
      `SELECT role, actif, email FROM profiles WHERE id = $1`,
      [u[0].id],
    );
    expect(profil[0].role).toBe("moderateur");
    expect(profil[0].actif).toBe(true);
    expect(profil[0].email).toBe("nouvelle-voix@test.local");

    // re-acceptation : jeton déjà consommé →400 (invitation invalide)
    const re = await accepterPOST(
      requete("POST", "/api/invitations/accepter", { token: tokInvite, corps: { jeton: jetonInv } }),
    );
    expect(re.status).toBe(400);

    // jeton inconnu →400
    expect(
      (
        await accepterPOST(
          requete("POST", "/api/invitations/accepter", {
            token: tokInvite,
            corps: { jeton: "a".repeat(64) },
          }),
        )
      ).status,
    ).toBe(400);

    // invitation expirée →400
    const inv2 = await inviterPOST(
      requete("POST", "/api/users/inviter", { token: tokDG, corps: { email: "expiree@test.local" } }),
    );
    const jetonExp = (await inv2.json()).jeton as string;
    await superQ(
      DB,
      `UPDATE invitations SET expire_le = now() - interval '1 minute' WHERE token = $1`,
      [jetonExp],
    );
    const u2 = await superQ<{ id: string }>(
      DB,
      `INSERT INTO auth.users (email) VALUES ('expiree@test.local') RETURNING id`,
    );
    const expired = await accepterPOST(
      requete("POST", "/api/invitations/accepter", {
        token: await jeton(u2[0].id),
        corps: { jeton: jetonExp },
      }),
    );
    expect(expired.status).toBe(400);
  });

  it("désactivation/ réactivation : DG + motif ; journaliste403 ; sans motif400", async () => {
    const cible = cast.j2.id;

    expect(
      (
        await userPATCH(
          requete("PATCH", `/api/users/${cible}`, {
            token: tokJ1,
            corps: { action: "desactiver", motif: "test" },
          }),
          { params: Promise.resolve({ id: cible }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await userPATCH(
          requete("PATCH", `/api/users/${cible}`, { token: tokDG, corps: { action: "desactiver" } }),
          { params: Promise.resolve({ id: cible }) },
        )
      ).status,
    ).toBe(400);

    const off = await userPATCH(
      requete("PATCH", `/api/users/${cible}`, {
        token: tokDG,
        corps: { action: "desactiver", motif: "absence prolongée" },
      }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(off.status).toBe(200);
    expect(
      (await superQ<{ actif: boolean }>(DB, `SELECT actif FROM profiles WHERE id = $1`, [cible]))[0]
        .actif,
    ).toBe(false);

    const aud = await superQ(
      DB,
      `SELECT 1 AS x FROM audit_logs WHERE action = 'desactivation' AND cible_id = $1`,
      [cible],
    );
    expect(aud).toHaveLength(1);

    const on = await userPATCH(
      requete("PATCH", `/api/users/${cible}`, { token: tokDG, corps: { action: "reactiver" } }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(on.status).toBe(200);
    expect(
      (await superQ<{ actif: boolean }>(DB, `SELECT actif FROM profiles WHERE id = $1`, [cible]))[0]
        .actif,
    ).toBe(true);
  });

  it("changement de rôle : DG seul ; rôle invalide400 ; DG unique409", async () => {
    const cible = cast.lecteur.id;

    expect(
      (
        await userPATCH(
          requete("PATCH", `/api/users/${cible}`, {
            token: tokJ1,
            corps: { action: "changer_role", role: "journaliste" },
          }),
          { params: Promise.resolve({ id: cible }) },
        )
      ).status,
    ).toBe(403);

    expect(
      (
        await userPATCH(
          requete("PATCH", `/api/users/${cible}`, {
            token: tokDG,
            corps: { action: "changer_role", role: "super-heros" },
          }),
          { params: Promise.resolve({ id: cible }) },
        )
      ).status,
    ).toBe(400);

    const ok = await userPATCH(
      requete("PATCH", `/api/users/${cible}`, {
        token: tokDG,
        corps: { action: "changer_role", role: "redacteur_en_chef" },
      }),
      { params: Promise.resolve({ id: cible }) },
    );
    expect(ok.status).toBe(200);
    expect(
      (await superQ<{ role: string }>(DB, `SELECT role FROM profiles WHERE id = $1`, [cible]))[0]
        .role,
    ).toBe("redacteur_en_chef");

    // un second directeur général →409 (unicité)
    const second = await userPATCH(
      requete("PATCH", `/api/users/${cast.j1.id}`, {
        token: tokDG,
        corps: { action: "changer_role", role: "directeur_general" },
      }),
      { params: Promise.resolve({ id: cast.j1.id }) },
    );
    expect(second.status).toBe(409);

    // rétablit l'état du cast (j1 redevenu journaliste pour les autres suites)
    await superQ(DB, `UPDATE profiles SET role = 'journaliste' WHERE id = $1`, [cast.j1.id]);
    await superQ(DB, `UPDATE profiles SET role = 'lecteur' WHERE id = $1`, [cast.lecteur.id]);
  });
});
