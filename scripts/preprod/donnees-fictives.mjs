#!/usr/bin/env node
// =====================================================================
// DESTINÉES30.NET — données FICTIVES de la préproduction
//
// Remplit la base de préproduction (jamais la production : refus si la
// base n'est pas locale) avec :
//   · un compte par rôle (direction, rédaction, modération, lecteur),
//     adresses en @preprod.invalid, mot de passe commun lu dans
//     PREPROD_MOT_DE_PASSE ;
//   · des articles publiés clairement marqués « fictif » ;
//   · des commentaires dans tous les statuts (en attente, publié,
//     rejeté, signalé, masqué), de visiteurs et de comptes.
// Usage : DATABASE_URL=… PREPROD_MOT_DE_PASSE=… node donnees-fictives.mjs
// =====================================================================
import { createRequire } from "node:module";
import { randomBytes, scryptSync } from "node:crypto";
import path from "node:path";

const { Client } = createRequire(path.join(process.cwd(), "package.json"))("pg");

const url = new URL(process.env.DATABASE_URL ?? "");
if (!["127.0.0.1", "localhost"].includes(url.hostname)) {
  console.error("REFUS : les données fictives ne s'écrivent que dans une base locale.");
  process.exit(1);
}
const MDP = process.env.PREPROD_MOT_DE_PASSE;
if (!MDP || MDP.length < 12) {
  console.error("REFUS : PREPROD_MOT_DE_PASSE absent ou trop court.");
  process.exit(1);
}

/** Même format de hachage que src/lib/server/auth.ts (scrypt$sel$dérivé). */
function hashMdp(motDePasse) {
  const sel = randomBytes(16);
  const derive = scryptSync(motDePasse, sel, 32, { N: 16384, r: 8, p: 1 });
  return `scrypt$${sel.toString("hex")}$${derive.toString("hex")}`;
}

/** Document de contenu (format de l'éditeur) à partir de paragraphes. */
const doc = (...paragraphes) => ({
  type: "doc",
  content: paragraphes.map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })),
});

const COMPTES = [
  { cle: "dg", email: "direction@preprod.invalid", nom: "Directeur Fictif", role: "directeur_general" },
  { cle: "chef", email: "redaction@preprod.invalid", nom: "Rédactrice en chef Fictive", role: "redacteur_en_chef" },
  { cle: "journaliste", email: "journaliste@preprod.invalid", nom: "Journaliste Fictif", role: "journaliste" },
  { cle: "moderateur", email: "moderation@preprod.invalid", nom: "Modérateur Fictif", role: "moderateur" },
  { cle: "lecteur", email: "lecteur@preprod.invalid", nom: "Lectrice Fictive", role: "lecteur" },
];

const ARTICLES = [
  ["politique", "Assemblée provinciale fictive : le budget de l'exercice adopté", "hero2"],
  ["education", "Une école imaginaire ouvre trois nouvelles salles de classe", "hero3"],
  ["sante", "Campagne fictive de vaccination dans dix aires de santé", "hero4"],
  ["environnement", "Reboisement : mille arbres plantés dans un village fictif", "hero5"],
  ["securite", "Patrouilles conjointes renforcées dans une commune imaginaire", "hero6"],
  ["finances", "Marché fictif : le prix du manioc se stabilise", "hero7"],
  ["provinces", "Route de desserte agricole réhabilitée (données de test)", "hero8"],
  ["analyse", "Analyse fictive : ce que change la décentralisation", "hero9"],
];

const db = new Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");

  // --- Comptes (auth.users → profil créé par le déclencheur, puis rôle) ---
  const ids = {};
  const hash = hashMdp(MDP);
  for (const c of COMPTES) {
    const u = await db.query(`INSERT INTO auth.users (email, raw_user_meta_data) VALUES ($1, $2) RETURNING id`, [c.email, { nom_complet: c.nom }]);
    const id = u.rows[0].id;
    ids[c.cle] = id;
    await db.query(
      `INSERT INTO profiles (id, email, nom_complet, role, actif, banni) VALUES ($1, $2, $3, $4, true, false)
       ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email, nom_complet = EXCLUDED.nom_complet, role = EXCLUDED.role`,
      [id, c.email, c.nom, c.role],
    );
    await db.query(`INSERT INTO comptes_locaux (id, email, mot_de_passe_hash) VALUES ($1, $2, $3)`, [id, c.email, hash]);
  }

  // --- Articles publiés, échelonnés sur les derniers jours ---
  const articleIds = [];
  for (const [i, [rubrique, titre, image]] of ARTICLES.entries()) {
    const slug = `fictif-${i + 1}-${titre.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 50)}`;
    const r = await db.query(
      `INSERT INTO articles (slug, titre, chapo, contenu, rubrique_id, auteur_id, statut, publie_le, image_url, image_alt, legende, credit, type)
       SELECT $1, $2, $3, $4::jsonb, r.id, $5, 'publie', now() - ($6 || ' hours')::interval, $7, $8, 'Image d''illustration (préproduction)', 'Préproduction', 'fait'
         FROM rubriques r WHERE r.slug = $9
       RETURNING id`,
      [
        slug,
        titre,
        "Article FICTIF de préproduction : il sert uniquement à tester le site avant une mise en ligne.",
        JSON.stringify(doc(
          "Ce texte est entièrement fictif. Il a été généré pour l'environnement de préproduction de Destinées30.",
          "Les noms, lieux et chiffres cités n'existent pas. Aucune information de ce paragraphe ne doit être reprise.",
          "Un troisième paragraphe permet de vérifier la mise en page des articles longs sur ordinateur, tablette et téléphone.",
        )),
        ids.journaliste,
        String(i * 7 + 1),
        `/Assets/hero/${image}.webp`,
        `Illustration fictive : ${titre}`,
        rubrique,
      ],
    );
    if (r.rows[0]) articleIds.push(r.rows[0].id);
  }

  // --- Commentaires dans tous les statuts ---
  const empreinte = () => randomBytes(32).toString("hex");
  const commentaires = [
    { a: 0, nom: "Visiteur Fictif", texte: "Commentaire fictif en attente de modération.", statut: "en_attente" },
    { a: 0, compte: "lecteur", texte: "Avis fictif d'une lectrice inscrite, déjà publié.", statut: "approuve" },
    { a: 1, nom: "Parent d'élève fictif", texte: "Bonne nouvelle pour les enfants (commentaire fictif).", statut: "approuve" },
    { a: 1, nom: "Spammeur fictif", texte: "Texte publicitaire fictif refusé par la modération.", statut: "refuse", motif: "Publicité" },
    { a: 2, nom: "Lecteur pressé", texte: "Commentaire fictif signalé par un lecteur.", statut: "signale" },
    { a: 3, compte: "lecteur", texte: "Commentaire fictif masqué après publication.", statut: "masque", motif: "Hors sujet" },
    { a: 4, nom: "Habitant fictif", texte: "Deuxième commentaire fictif en attente.", statut: "en_attente" },
  ];
  for (const c of commentaires) {
    const r = await db.query(
      `INSERT INTO commentaires (article_id, auteur_id, auteur_nom, contenu, empreinte_ip) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [articleIds[c.a], c.compte ? ids[c.compte] : null, c.compte ? null : c.nom, c.texte, empreinte()],
    );
    // L'insertion force « en_attente » (déclencheur) : statut cible ensuite
    if (c.statut !== "en_attente") {
      await db.query(`UPDATE commentaires SET statut = $2, motif = $3, signalements = $4 WHERE id = $1`, [
        r.rows[0].id, c.statut, c.motif ?? null, c.statut === "signale" ? 3 : 0,
      ]);
    }
  }

  await db.query("COMMIT");
  console.log(`>> Données fictives : ${COMPTES.length} comptes, ${articleIds.length} articles, ${commentaires.length} commentaires.`);
} catch (e) {
  await db.query("ROLLBACK").catch(() => {});
  console.error("ÉCHEC des données fictives :", e.message);
  process.exitCode = 1;
} finally {
  await db.end();
}
