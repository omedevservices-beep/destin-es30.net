// =====================================================================
// JWT — les deux modes de vérification (secret partagé HS256 OU clés
// asymétriques RS256 via JWKS) + rejets (alg none, HS512, mauvais
// secret, clé du mauvais type).
// =====================================================================
import { createServer } from "node:http";
import { generateKeyPairSync, sign as signCrypto, createPrivateKey } from "node:crypto";
import { SignJWT, exportJWK, importJWK, type JWK } from "jose";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { lireJWT } from "../../src/lib/server/jwt";

const SECRET = "test-jwt-secret-api";

function requeteAvecBearer(token: string): Request {
  return new Request("http://test.local/x", { headers: { authorization: `Bearer ${token}` } });
}

async function hs256(over: Record<string, unknown> = {}, secret = SECRET): Promise<string> {
  return new SignJWT({ role: "authenticated", ...over })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject("11111111-1111-4111-8111-111111111111")
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(secret));
}

describe("JWT — mode secret partagé (HS256)", () => {
  beforeAll(() => {
    delete process.env.SUPABASE_JWT_JWKS_URL;
    process.env.SUPABASE_JWT_SECRET = SECRET;
  });

  it("jeton HS256 valide → session", async () => {
    const s = await lireJWT(requeteAvecBearer(await hs256()));
    expect(s?.sub).toBe("11111111-1111-4111-8111-111111111111");
    expect(s?.role).toBe("authenticated");
  });

  it("mauvais secret → rejet (anon)", async () => {
    expect(await lireJWT(requeteAvecBearer(await hs256({}, "autre-secret")))).toBeNull();
  });

  it("alg « none » → rejet", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ sub: "11111111-1111-4111-8111-111111111111", role: "authenticated" }),
    ).toString("base64url");
    expect(await lireJWT(requeteAvecBearer(`${header}.${payload}.`))).toBeNull();
  });

  it("HS512 (algorithme non autorisé) → rejet", async () => {
    const { SignJWT: S } = await import("jose");
    const tok = await new S({ role: "authenticated" })
      .setProtectedHeader({ alg: "HS512" })
      .setSubject("11111111-1111-4111-8111-111111111111")
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    expect(await lireJWT(requeteAvecBearer(tok))).toBeNull();
  });

  it("jeton sans sub → rejet", async () => {
    const tok = await new SignJWT({ role: "authenticated" })
      .setProtectedHeader({ alg: "HS256" })
      .setExpirationTime("1h")
      .sign(new TextEncoder().encode(SECRET));
    expect(await lireJWT(requeteAvecBearer(tok))).toBeNull();
  });
});

describe("JWT — mode clés asymétriques (RS256 + JWKS)", () => {
  let serveur: ReturnType<typeof createServer>;
  let urlJwks: string;
  let prive: ReturnType<typeof createPrivateKey>;
  let pubJwk: JWK;

  beforeAll(async () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    prive = privateKey;
    pubJwk = { ...(await exportJWK(publicKey)), alg: "RS256", use: "sig", kid: "test-key" };

    serveur = createServer((req, res) => {
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify({ keys: [pubJwk] }));
    });
    await new Promise<void>((r) => serveur.listen(0, "127.0.0.1", r));
    const port = (serveur.address() as { port: number }).port;
    urlJwks = `http://127.0.0.1:${port}/.well-known/jwks.json`;

    process.env.SUPABASE_JWT_JWKS_URL = urlJwks;
    // le secret reste présent : le mode JWKS doit le PRÉVALOIR
    process.env.SUPABASE_JWT_SECRET = SECRET;
  });

  afterAll(async () => {
    delete process.env.SUPABASE_JWT_JWKS_URL;
    await new Promise<void>((r) => serveur.close(() => r()));
  });

  async function rs256(): Promise<string> {
    const key = await importJWK({ ...pubJwk, alg: "RS256" }, "RS256");
    // signe avec la clé privée (crypto natif pour RS256)
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({
        sub: "22222222-2222-4222-8222-222222222222",
        role: "authenticated",
        iat: Math.floor(Date.now() / 1000),
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url");
    const donnees = `${header}.${payload}`;
    const sig = signCrypto("RSA-SHA256", Buffer.from(donnees), prive).toString("base64url");
    void key;
    return `${donnees}.${sig}`;
  }

  it("RS256 vérifié via le JWKS du projet → session", async () => {
    const s = await lireJWT(requeteAvecBearer(await rs256()));
    expect(s?.sub).toBe("22222222-2222-4222-8222-222222222222");
  });

  it("en mode JWKS, un HS256 n'est plus accepté (algorithme imposé)", async () => {
    expect(await lireJWT(requeteAvecBearer(await hs256()))).toBeNull();
  });

  it("RS256 signé avec une autre clé → rejet", async () => {
    const autre = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: "test-key" })).toString("base64url");
    const payload = Buffer.from(
      JSON.stringify({ sub: "33333333-3333-4333-8333-333333333333", exp: Math.floor(Date.now() / 1000) + 3600 }),
    ).toString("base64url");
    const donnees = `${header}.${payload}`;
    const sig = signCrypto("RSA-SHA256", Buffer.from(donnees), autre.privateKey).toString("base64url");
    expect(await lireJWT(requeteAvecBearer(`${donnees}.${sig}`))).toBeNull();
  });
});
