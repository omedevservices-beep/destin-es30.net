// =====================================================================
// PREUVE RLS #5 — PUSH · DROIT DE RÉPONSE · NEWSLETTER · RÉGLAGES
// =====================================================================
import { beforeAll, describe, expect, it } from "vitest";
import { attendErreur, q, superQ, withRole } from "../helpers/db";
import { articleDe, creerCast, type Cast } from "../helpers/fixtures";

const DB = "destinees30_test";

const ABONNEMENT = {
  endpoint: "https://push.example.com/endpoint-test-rls-0001",
  p256dh: "BGEs3qJ0l3E0hX1k9m2p4r6t8v0x2z4a6c8e0g1i3k5m7o9q1s3u5w7y9b1d3f5h7j9l",
  auth: "aBcDeFgHiJkLmNoPqRsTuVwXyZ0123456789",
};

describe("Push, droit de réponse, newsletter, réglages", () => {
  let cast: Cast;
  let articlePublic: string;

  beforeAll(async () => {
    cast = await creerCast(DB);
    articlePublic = await articleDe(DB, cast.j1, {
      statut: "publie",
      publieLe: new Date(Date.now() - 1000),
    });
    // un envoi de référence pour les lectures
    await superQ(
      DB,
      `INSERT INTO push_envois (article_id, rubrique, titre, chapo_140, lien, statut, clics)
       VALUES ($1, 'politique', 'Titre push', 'Chapô court', 'http://x/article/y', 'envoye', 2)`,
      [articlePublic],
    );
  });

  // ---------------------------------------------------------------- PUSH
  it("un visiteur enregistre son abonnement (anon INSERT)", async () => {
    // Pas de RETURNING côté anon : PostgreSQL exige que la ligne rendue
    // satisfasse aussi la politique SELECT (owner-only ici) — on vérifie
    // l'insertion en superuser à la place.
    await q(
      DB,
      "anon",
      {},
      `INSERT INTO push_subscriptions (endpoint, p256dh, auth, rubriques, urgent)
       VALUES ($1, $2, $3, ARRAY['politique','sport'], true)`,
      [ABONNEMENT.endpoint, ABONNEMENT.p256dh, ABONNEMENT.auth],
    );
    const rows = await superQ(DB, `SELECT id FROM push_subscriptions WHERE endpoint = $1`, [
      ABONNEMENT.endpoint,
    ]);
    expect(rows).toHaveLength(1);
  });

  it("personne ne lit la liste des abonnements, sauf le propriétaire et le DG", async () => {
    expect(await q(DB, "anon", {}, `SELECT count(*) n FROM push_subscriptions`)).toEqual([{ n: "0" }]);
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.lecteur.id }, `SELECT count(*) n FROM push_subscriptions`))[0].n),
    ).toBe(0);
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.dg.id }, `SELECT count(*) n FROM push_subscriptions`))[0].n),
    ).toBeGreaterThanOrEqual(1);
  });

  it("impossible de s'abonner au nom d'un autre utilisateur", async () => {
    await attendErreur(
      q(
        DB,
        "authenticated",
        { sub: cast.lecteur.id },
        `INSERT INTO push_subscriptions (endpoint, p256dh, auth, rubriques, user_id)
         VALUES ($1, $2, $3, ARRAY['politique'], $4)`,
        ["https://push.example.com/usurpation-endpoint", ABONNEMENT.p256dh, ABONNEMENT.auth, cast.j1.id],
      ),
      "violates row-level security policy",
    );
  });

  it("le journal des envois n'est lisible que par la direction", async () => {
    expect(await q(DB, "anon", {}, `SELECT count(*) FROM push_envois`)).toEqual([{ count: "0" }]);
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.lecteur.id }, `SELECT count(*) n FROM push_envois`))[0].n),
    ).toBe(0);
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.rec.id }, `SELECT count(*) n FROM push_envois`))[0].n),
    ).toBeGreaterThanOrEqual(1);
    // les clics sont journalisés
    const clics = await superQ<{ clics: number }>(DB, `SELECT clics FROM push_envois WHERE statut='envoye'`);
    expect(clics[0].clics).toBeGreaterThan(0);
  });

  // --------------------------------------------------- DROIT DE RÉPONSE
  it("dépôt public d'une demande de droit de réponse (statut « recue »)", async () => {
    // INSERT sans RETURNING (politique SELECT = direction uniquement) :
    // on relit ensuite en superuser.
    await q(
      DB,
      "anon",
      { ip: "ip-droit-1" },
      `INSERT INTO demandes_droit_reponse
         (demandeur_nom, organisation, contact, article_id, texte_demande, empreinte_ip)
       VALUES ('Citoyen Test', 'Association Test', 'citoyen@example.org', $1,
               'Je demande l''exercice de mon droit de réponse concernant un article précisément identifié.', $2)`,
      [articlePublic, "ip-droit-1"],
    );
    const rows = await superQ<{ id: string; statut: string }>(
      DB,
      `SELECT id, statut FROM demandes_droit_reponse WHERE empreinte_ip = $1`,
      ["ip-droit-1"],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0].statut).toBe("recue");

    // le public ne lit aucune demande
    expect(await q(DB, "anon", {}, `SELECT count(*) FROM demandes_droit_reponse`)).toEqual([{ count: "0" }]);
    // la direction oui
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.dg.id }, `SELECT count(*) n FROM demandes_droit_reponse`))[0].n),
    ).toBeGreaterThanOrEqual(1);

    // traitement par le DG
    await withRole(DB, "authenticated", { sub: cast.dg.id }, (c) =>
      c.query(`UPDATE demandes_droit_reponse SET statut='en_cours' WHERE id=$1`, [rows[0].id]),
    );
    const apres = await superQ<{ statut: string }>(
      DB,
      `SELECT statut FROM demandes_droit_reponse WHERE id=$1`,
      [rows[0].id],
    );
    expect(apres[0].statut).toBe("en_cours");
  });

  // ------------------------------------------------------- NEWSLETTER
  it("newsletter : dépôt anonyme, emails invisibles, double opt-in", async () => {
    const token = "token-newsletter-test-0001";
    await q(
      DB,
      "anon",
      { ip: "ip-news-1" },
      `INSERT INTO newsletter_abonnes (email, token, empreinte_ip) VALUES ($1, $2, $3)`,
      ["lecteur@example.org", token, "ip-news-1"],
    );

    // aucun lecteur ne voit les adresses
    expect(await q(DB, "anon", {}, `SELECT count(*) FROM newsletter_abonnes`)).toEqual([{ count: "0" }]);
    expect(
      Number((await q<{ n: string }>(DB, "authenticated", { sub: cast.lecteur.id }, `SELECT count(*) n FROM newsletter_abonnes`))[0].n),
    ).toBe(0);

    // confirmation par lien (double opt-in), appelable anonymement
    const conf = await q<{ confirmer_newsletter: string }>(
      DB,
      "anon",
      {},
      `SELECT confirmer_newsletter($1)`,
      [token],
    );
    expect(conf[0].confirmer_newsletter).toBe("lecteur@example.org");
    const statut = await superQ<{ statut: string }>(DB, `SELECT statut FROM newsletter_abonnes WHERE token=$1`, [token]);
    expect(statut[0].statut).toBe("confirme");

    // un second appel échoue (lien déjà utilisé)
    await attendErreur(q(DB, "anon", {}, `SELECT confirmer_newsletter($1)`, [token]), "VALIDATION: lien de confirmation");
  });

  // ------------------------------------------------------------ RÉGLAGES
  it("réglages : lecture publique, écriture réservée au DG", async () => {
    const pub = await q<{ valeur: unknown }>(DB, "anon", {}, `SELECT valeur FROM settings WHERE cle='nom_media'`);
    expect(JSON.stringify(pub[0].valeur)).toContain("DESTINÉES30.NET");

    const anonMaj = await q(DB, "anon", {}, `UPDATE settings SET valeur='"x"'::jsonb WHERE cle='nom_media' RETURNING cle`);
    expect(anonMaj).toHaveLength(0);

    const recMaj = await q(
      DB,
      "authenticated",
      { sub: cast.rec.id },
      `UPDATE settings SET valeur='"x"'::jsonb WHERE cle='nom_media' RETURNING cle`,
    );
    expect(recMaj).toHaveLength(0);

    const dgMaj = await q<{ cle: string }>(
      DB,
      "authenticated",
      { sub: cast.dg.id },
      `UPDATE settings SET valeur='"DESTINÉES30.NET"'::jsonb WHERE cle='nom_media' RETURNING cle`,
    );
    expect(dgMaj).toHaveLength(1);
  });

  // ----------------------------------------------------------- TAXONOMIE
  it("les 35 rubriques du menu sont présentes et actives, dans l'ordre", async () => {
    const rows = await q<{ slug: string }>(DB, "anon", {}, `SELECT slug FROM rubriques WHERE actif ORDER BY ordre`);
    expect(rows.map((r) => r.slug)).toEqual([
      "actualite", "analyse", "securite", "politique", "education", "environnement", "provinces",
      "national", "sante", "finances", "budget", "enquete", "transport", "sport", "mines", "medias",
      "societe", "justice", "energie", "agriculture", "genre", "defense", "social", "diplomatie",
      "infrastructures", "afrique", "international", "economie", "entrepreneuriat", "religion",
      "action-humanitaire", "science", "communication", "developpement", "culture",
    ]);
  });

  it("taxonomie : le public ne crée pas de rubrique, la direction oui", async () => {
    await attendErreur(
      q(
        DB,
        "anon",
        {},
        `INSERT INTO rubriques (slug, nom, ordre) VALUES ('pirate', 'Pirate', 99)`,
      ),
      "violates row-level security policy",
    );
    const rows = await q(
      DB,
      "authenticated",
      { sub: cast.dg.id },
      `INSERT INTO rubriques (slug, nom, ordre) VALUES ('insert-test-dg', 'Insert test', 98) RETURNING slug`,
    );
    expect(rows).toHaveLength(1);
    await superQ(DB, `DELETE FROM rubriques WHERE slug='insert-test-dg'`);
  });

  it("compte DG unique (contrainte du cahier)", async () => {
    await attendErreur(
      superQ(
        DB,
        `INSERT INTO auth.users (email) VALUES ('dg2@test.local') RETURNING id`,
      ).then(async (u) => {
        await superQ(
          DB,
          `INSERT INTO profiles (id, email, nom_complet, role) VALUES ($1, 'dg2@test.local', 'Second DG', 'directeur_general')
           ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role`,
          [u[0].id],
        );
      }),
      "unique",
    );
  });
});
