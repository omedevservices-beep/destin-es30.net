#!/usr/bin/env node
// =====================================================================
// DESTINÉES30.NET — RECETTE de la préproduction (avant toute mise en ligne)
//
// Vérifie, sur le site de préproduction (données fictives uniquement) :
//   1. les pages publiques et d'administration : réponse, CSP à nonce,
//      aucune violation, React actif, menu mobile ;
//   2. les routes API sans compte : rien de privé ne répond ;
//   3. les en-têtes de sécurité ;
//   4. le parcours complet des commentaires : visiteur (vrai navigateur),
//      compte connecté, gestion, approbation, modification, rejet,
//      suppression, anti-spam, injection, doublon, quota, bannissement ;
//   5. les notifications de l'administration (API + cloche à l'écran) ;
//   6. l'historique de chaque commentaire (journal d'audit) ;
//   7. le formulaire de commentaire sur téléphone, tablette et ordinateur.
//
// Refuse de tourner contre autre chose qu'une adresse locale : la
// production n'est jamais touchée.
// Usage : node scripts/preprod/recette.mjs [http://127.0.0.1:3200] [dossier_captures]
// =====================================================================
import { createRequire } from "node:module";
import { readFileSync, readdirSync, statSync, mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHmac, randomInt } from "node:crypto";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPIE = path.resolve(APP, "..", "destinees30-preprod");
const BASE = process.argv[2] ?? "http://127.0.0.1:3200";
const CAPTURES = process.argv[3] ?? path.join(COPIE, "test-results", "recette");
mkdirSync(CAPTURES, { recursive: true });

if (!["127.0.0.1", "localhost"].includes(new URL(BASE).hostname)) {
  console.error("REFUS : la recette ne s'exécute que sur la préproduction locale.");
  process.exit(1);
}

// --- Configuration de la préproduction (valeurs fictives) ---
const ENV = Object.fromEntries(
  readFileSync(path.join(COPIE, ".env"), "utf8")
    .split(/\r?\n/)
    .map((l) => /^([A-Z0-9_]+)=(.*)$/.exec(l.trim()))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);
const req = createRequire(path.join(COPIE, "package.json"));
const { Client } = req("pg");
const { chromium } = req("playwright");
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MARQUE = "recette" + randomInt(1e6).toString(36);

const db = new Client({ connectionString: ENV.DATABASE_URL });
await db.connect();
const q = async (s, p = []) => (await db.query(s, p)).rows;

// --- Bilan ---
const resultats = [];
let section = "";
function titre(t) {
  section = t;
  console.log(`\n=== ${t}`);
}
function verifier(nom, ok, detail = "") {
  resultats.push({ section, nom, ok: !!ok });
  console.log(`${ok ? "OK   " : "ÉCHEC"} ${nom}${detail ? " — " + detail : ""}`);
}

// --- Aides HTTP (une IP fictive différente par scénario : quotas indépendants) ---
const prefixeIp = `198.18.${randomInt(256)}`;
let compteurIp = 1;
const nouvelleIp = () => `${prefixeIp}.${compteurIp++ % 255}`;
function entetes(ip, extra = {}) {
  return { "content-type": "application/json", "user-agent": UA, origin: BASE, "sec-fetch-site": "same-origin", "cf-connecting-ip": ip, ...extra };
}
async function api(chemin, { methode = "GET", token, corps, ip = nouvelleIp(), extra = {} } = {}) {
  const r = await fetch(BASE + chemin, {
    method: methode,
    redirect: "manual",
    headers: entetes(ip, { ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }),
    body: corps !== undefined ? JSON.stringify(corps) : undefined,
  });
  return { s: r.status, h: r.headers, j: await r.json().catch(() => ({})) };
}
const jetonFormulaire = (slug, t) => createHmac("sha256", ENV.VUES_SECRET).update(`commentaire|${slug}|${t}`).digest("hex");
async function connecter(email) {
  const r = await api("/api/auth/connexion", { methode: "POST", corps: { email, mot_de_passe: ENV.PREPROD_MOT_DE_PASSE } });
  return r.j.token ? { token: r.j.token, session: r.j.session } : null;
}

const nav = await chromium.launch();
try {
  const slug = (await q(`SELECT slug FROM articles WHERE statut='publie' ORDER BY publie_le DESC LIMIT 1`))[0]?.slug;
  if (!slug) throw new Error("aucun article publié en préproduction (lancer : preprod.mjs base)");

  // ===================================================================
  titre("1. Pages et CSP");
  const PAGES = ["/", "/rubrique/politique", "/recherche?q=fictif", `/article/${slug}`, "/contact", "/a-propos", "/charte",
    "/mentions-legales", "/droit-de-reponse", "/connexion", "/admin/connexion", "/admin", "/page-inexistante"];
  const ctxMobile = await nav.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, userAgent: UA });
  await ctxMobile.addInitScript(() => {
    window.__violations = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__violations.push(e.violatedDirective));
  });
  for (const p of PAGES) {
    const page = await ctxMobile.newPage();
    const rep = await page.goto(BASE + p, { waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    const m = await page.evaluate(() => ({
      violations: window.__violations,
      hydrate: [...document.querySelectorAll("body *")].some((n) => Object.keys(n).some((k) => k.startsWith("__react"))),
    }));
    const csp = rep.headers()["content-security-policy"] ?? "";
    const attendu = p === "/page-inexistante" ? 404 : 200;
    verifier(`${p}`, rep.status() === attendu && m.violations.length === 0 && m.hydrate && /nonce-/.test(csp),
      `HTTP ${rep.status()}, violations ${m.violations.length}, React ${m.hydrate}`);
    await page.close();
  }
  const accueil = await ctxMobile.newPage();
  await accueil.goto(BASE + "/", { waitUntil: "networkidle" });
  const boutonMenu = accueil.locator("header button[aria-expanded]").first();
  if (await boutonMenu.count()) {
    await boutonMenu.click();
    await accueil.waitForTimeout(400);
    verifier("Menu mobile s'ouvre", (await boutonMenu.getAttribute("aria-expanded")) === "true");
  }
  await ctxMobile.close();

  // ===================================================================
  titre("2. Routes API sans compte");
  const PUBLIQUES = new Set(["GET /api/articles", "GET /api/articles/x", "GET /api/rubriques", "GET /api/rubriques/x", "GET /api/sous-rubriques",
    "GET /api/mots-cles", "GET /api/recherche", "GET /api/settings", "GET /api/comments", "GET /api/auth/session", "GET /api/stats",
    // compteur de vues : répond 202 sans rien compter (aucune information divulguée)
    "POST /api/articles/x/vue"]);
  const routes = [];
  (function parcourir(d) {
    for (const f of readdirSync(d)) {
      const p = path.join(d, f);
      if (statSync(p).isDirectory()) parcourir(p);
      else if (f === "route.ts") routes.push(p);
    }
  })(path.join(COPIE, "src", "app", "api"));
  let fuites = 0;
  for (const r of routes) {
    const chemin = "/" + path.relative(path.join(COPIE, "src", "app"), r).replace(/\\/g, "/").replace(/\/route\.ts$/, "")
      .replace(/\[[^\]]+\]/g, (m) => (m.includes("id") ? "00000000-0000-0000-0000-000000000000" : "x"));
    const methodes = [...readFileSync(r, "utf8").matchAll(/export (?:async )?function (GET|POST|PUT|PATCH|DELETE)/g)].map((m) => m[1]);
    for (const m of methodes) {
      const rep = await fetch(BASE + chemin, { method: m, redirect: "manual", headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", "cf-connecting-ip": nouvelleIp() }, body: m === "GET" ? undefined : "{}" });
      const cle = `${m} ${chemin.replace(/00000000-0000-0000-0000-000000000000/g, "x")}`;
      if (rep.status >= 200 && rep.status < 300 && !PUBLIQUES.has(cle)) {
        fuites++;
        console.log(`   ⚠ ${rep.status} ${cle}`);
      }
    }
  }
  verifier(`Aucune route privée accessible sans compte (${routes.length} routes)`, fuites === 0, `${fuites} alerte(s)`);

  // ===================================================================
  titre("3. En-têtes de sécurité");
  const h = (await fetch(BASE + "/")).headers;
  verifier("X-Frame-Options / frame-ancestors", /DENY/i.test(h.get("x-frame-options") ?? "") || /frame-ancestors 'none'/.test(h.get("content-security-policy") ?? ""));
  verifier("X-Content-Type-Options nosniff", h.get("x-content-type-options") === "nosniff");
  verifier("Referrer-Policy présente", !!h.get("referrer-policy"));
  verifier("X-Powered-By absent", !h.get("x-powered-by"));

  // ===================================================================
  titre("4. Commentaires");
  const lecteur = await connecter("lecteur@preprod.invalid");
  const chef = await connecter("redaction@preprod.invalid");
  const moderateur = await connecter("moderation@preprod.invalid");
  verifier("Connexion des comptes fictifs", lecteur && chef && moderateur);

  // Visiteur dans un vrai navigateur
  const ipVisiteur = nouvelleIp();
  const page = await nav.newPage({ userAgent: UA, extraHTTPHeaders: { "cf-connecting-ip": ipVisiteur } });
  await page.goto(`${BASE}/article/${slug}`, { waitUntil: "load" });
  verifier("Formulaire visible sans compte", await page.locator("textarea").first().isVisible());
  await page.waitForTimeout(3500);
  const texteVisiteur = `Merci pour cet article très clair, ${MARQUE} visiteur.`;
  await page.getByLabel(/nom|pseudo/i).first().fill("Jean Visiteur");
  await page.locator("textarea").first().fill(texteVisiteur);
  await page.getByRole("button", { name: /publier|envoyer/i }).first().click();
  await page.waitForTimeout(2500);
  verifier("Message « en attente de modération » affiché", /attente|modération/i.test(await page.locator("body").innerText()));
  const [cV] = await q(`SELECT id, auteur_id, auteur_nom, statut, empreinte_ip FROM commentaires WHERE contenu=$1`, [texteVisiteur]);
  verifier("Enregistré, rattaché à l'article, en attente", cV && cV.auteur_nom === "Jean Visiteur" && cV.auteur_id === null && cV.statut === "en_attente");
  verifier("IP jamais stockée en clair", /^[0-9a-f]{64}$/.test(cV?.empreinte_ip ?? ""));
  let pub = await api(`/api/comments?article=${slug}`);
  verifier("Invisible du public avant approbation", !pub.j.commentaires?.some((c) => c.id === cV.id));

  // Compte connecté
  const texteLecteur = `Point de vue d'une lectrice inscrite, ${MARQUE}.`;
  const rl = await api("/api/comments", { methode: "POST", token: lecteur.token, corps: { article: slug, contenu: texteLecteur } });
  const [cL] = await q(`SELECT id, auteur_id, statut FROM commentaires WHERE contenu=$1`, [texteLecteur]);
  verifier("Compte connecté : accepté et en attente", rl.s === 201 && cL?.auteur_id === lecteur.session.id && cL?.statut === "en_attente", `HTTP ${rl.s}`);

  // Gestion
  verifier("Lecteur : gestion refusée (403)", (await api("/api/comments?statut=tous", { token: lecteur.token })).s === 403);
  verifier("Sans compte : gestion refusée (401)", (await api("/api/comments?statut=tous")).s === 401);
  const adm = await api(`/api/comments?statut=tous&q=${MARQUE}`, { token: chef.token });
  const vV = adm.j.commentaires?.find((c) => c.id === cV.id);
  verifier("Visible dans la gestion avec nom, texte, article, date, statut", vV?.auteur === "Jean Visiteur" && vV?.contenu === texteVisiteur && vV?.article_slug === slug && vV?.cree_le && vV?.statut === "en_attente");
  verifier("Empreinte jamais renvoyée", !JSON.stringify(adm.j).includes(cV.empreinte_ip));
  verifier("Six compteurs présents", ["tous", "en_attente", "approuve", "refuse", "signale", "masque"].every((k) => typeof adm.j.compteurs?.[k] === "number"));
  const filtre = await api(`/api/comments?statut=en_attente&article=${slug}&q=Jean`, { token: chef.token });
  verifier("Filtres statut + article + auteur", filtre.j.commentaires?.some((c) => c.id === cV.id) && !filtre.j.commentaires?.some((c) => c.id === cL.id));

  // Approbation → publication
  verifier("Approbation", (await api(`/api/comments/${cV.id}`, { methode: "PATCH", token: moderateur.token, corps: { action: "approuver" } })).s === 200);
  pub = await api(`/api/comments?article=${slug}`);
  const publie = pub.j.commentaires?.find((c) => c.id === cV.id);
  verifier("Publié, sans motif ni empreinte côté public", publie && !("motif" in publie) && !("empreinte_ip" in publie));
  const pArt = await nav.newPage({ userAgent: UA });
  await pArt.goto(`${BASE}/article/${slug}`, { waitUntil: "load" });
  verifier("Affiché sur la page de l'article", (await pArt.content()).includes(texteVisiteur));
  await pArt.close();

  // Modification, rejet, suppression
  const corrige = `Merci pour cet article, ${MARQUE} (corrigé).`;
  const md = await api(`/api/comments/${cV.id}`, { methode: "PATCH", token: chef.token, corps: { action: "modifier", contenu: corrige } });
  const [apres] = await q(`SELECT contenu, contenu_original FROM commentaires WHERE id=$1`, [cV.id]);
  verifier("Modification, original conservé", md.s === 200 && apres.contenu === corrige && apres.contenu_original === texteVisiteur);
  verifier("Modérateur : modification refusée (direction seule)", (await api(`/api/comments/${cV.id}`, { methode: "PATCH", token: moderateur.token, corps: { action: "modifier", contenu: "x x x" } })).s === 403);
  await api(`/api/comments/${cL.id}`, { methode: "PATCH", token: moderateur.token, corps: { action: "refuser", motif: "Test de rejet" } });
  const rejetes = await api(`/api/comments?statut=refuse&q=${MARQUE}`, { token: chef.token });
  verifier("Rejeté : reste visible dans la gestion avec son motif", rejetes.j.commentaires?.some((c) => c.id === cL.id && c.motif === "Test de rejet"));
  verifier("Suppression refusée sans compte", (await api(`/api/comments/${cL.id}`, { methode: "DELETE" })).s === 401);
  const sup = await api(`/api/comments/${cL.id}`, { methode: "DELETE", token: chef.token, corps: { motif: "Test de suppression" } });
  verifier("Suppression définitive tracée au journal", sup.s === 200 && (await q(`SELECT 1 FROM commentaires WHERE id=$1`, [cL.id])).length === 0 &&
    (await q(`SELECT 1 FROM audit_logs WHERE action='suppression_commentaire' AND cible_id=$1`, [cL.id])).length === 1);

  // Anti-spam
  const t0 = Date.now() - 5000;
  const corps = (n, extra = {}) => ({ article: slug, nom: `Testeur ${n}`, contenu: `Avis numéro ${n} sur ce sujet, ${MARQUE}.`, jeton: jetonFormulaire(slug, t0), t: t0, site: "", ...extra });
  const cas = async (nom, c, attendu, extra = {}) => {
    const r = await api("/api/comments", { methode: "POST", corps: c, extra });
    verifier(nom, attendu(r.s), `HTTP ${r.s}`);
    return r;
  };
  await cas("Champ piège rempli : faux succès", corps(1, { site: "http://spam.example" }), (s) => s === 201);
  verifier("… et rien d'enregistré", (await q(`SELECT 1 FROM commentaires WHERE contenu=$1`, [corps(1).contenu])).length === 0);
  const tt = Date.now();
  await cas("Envoi trop rapide refusé", corps(2, { jeton: jetonFormulaire(slug, tt), t: tt }), (s) => s === 400);
  await cas("Jeton falsifié refusé", corps(3, { jeton: "a".repeat(64) }), (s) => s === 403);
  await cas("Sans jeton refusé", corps(4, { jeton: undefined, t: undefined }), (s) => s === 403 || s === 400);
  const tv = Date.now() - 7 * 3600 * 1000;
  await cas("Jeton expiré refusé", corps(5, { jeton: jetonFormulaire(slug, tv), t: tv }), (s) => s === 400);
  await cas("Robot (curl) refusé", corps(6), (s) => s === 403, { "user-agent": "curl/8.5" });
  await cas("Autre site refusé", corps(7), (s) => s === 403, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
  await cas("Sans nom refusé", corps(8, { nom: undefined }), (s) => s === 400);
  await cas("Nom réservé refusé", corps(9, { nom: "La Rédaction" }), (s) => s === 400);
  await cas("Nom avec code refusé", corps(10, { nom: "<script>x" }), (s) => s === 400);
  await cas("Plus de deux liens refusé", corps(11, { contenu: "Voir https://a.example https://b.example https://c.example" }), (s) => s === 400);
  await cas("Répétition en masse refusée", corps(12, { contenu: "a".repeat(40) }), (s) => s === 400);
  await cas("Texte trop long refusé", corps(13, { contenu: "mot ".repeat(600) }), (s) => s === 400);
  const html = `<img src=x onerror=alert(1)> test ${MARQUE}`;
  const inj = await cas("Balises HTML acceptées en attente", corps(14, { contenu: html }), (s) => s === 201);
  if (inj.j.commentaire) {
    await api(`/api/comments/${inj.j.commentaire.id}`, { methode: "PATCH", token: chef.token, corps: { action: "approuver" } });
    const p2 = await nav.newPage({ userAgent: UA });
    let alerte = false;
    p2.on("dialog", async (d) => { alerte = true; await d.dismiss(); });
    await p2.goto(`${BASE}/article/${slug}`, { waitUntil: "load" });
    await p2.waitForTimeout(1500);
    verifier("Injection neutralisée (texte brut, aucune alerte)", (await p2.locator('img[src="x"]').count()) === 0 && !alerte && (await p2.locator("body").innerText()).includes("<img src=x"));
    await p2.close();
  }
  const ipQ = nouvelleIp();
  const d1 = await api("/api/comments", { methode: "POST", corps: corps(30), ip: ipQ });
  const d2 = await api("/api/comments", { methode: "POST", corps: corps(30), ip: ipQ });
  verifier("Doublon refusé", d1.s === 201 && d2.s !== 201, `${d1.s}/${d2.s}`);
  await api("/api/comments", { methode: "POST", corps: corps(31), ip: ipQ });
  await api("/api/comments", { methode: "POST", corps: corps(32), ip: ipQ });
  verifier("Quota visiteur appliqué", (await api("/api/comments", { methode: "POST", corps: corps(33), ip: ipQ })).s === 429);
  const ipB = nouvelleIp();
  const b1 = await api("/api/comments", { methode: "POST", corps: corps(40), ip: ipB });
  const ban = await api(`/api/comments/${b1.j.commentaire?.id}/bannir`, { methode: "POST", token: moderateur.token, corps: { motif: "Test de bannissement" } });
  verifier("Visiteur banni ne peut plus commenter", ban.s === 200 && (await api("/api/comments", { methode: "POST", corps: corps(41), ip: ipB })).s === 403);

  // ===================================================================
  titre("5. Notifications de l'administration");
  verifier("Sans compte : 401", (await api("/api/comments/notifications")).s === 401);
  verifier("Lecteur : 403", (await api("/api/comments/notifications", { token: lecteur.token })).s === 403);
  const n0 = await api("/api/comments/notifications", { token: moderateur.token });
  const [base0] = await q(`SELECT count(*) FILTER (WHERE statut='en_attente')::int a, count(*) FILTER (WHERE statut='signale')::int s FROM commentaires`);
  verifier("Compteurs exacts (en attente, signalés)", n0.s === 200 && n0.j.en_attente === base0.a && n0.j.signales === base0.s, `${n0.j.en_attente}/${base0.a}`);
  verifier("Réponse jamais mise en cache", /no-store/.test(n0.h.get("cache-control") ?? ""));
  verifier("Aucune donnée sensible renvoyée", !/empreinte|email|@/.test(JSON.stringify(n0.j.derniers ?? [])));

  // La cloche à l'écran : badge, puis arrivée d'un nouveau commentaire
  const pAdm = await nav.newPage({ userAgent: UA, viewport: { width: 1280, height: 800 } });
  await pAdm.goto(`${BASE}/`, { waitUntil: "load" });
  await pAdm.evaluate(([t, s]) => { localStorage.setItem("d30_token", t); localStorage.setItem("d30_session", s); }, [moderateur.token, JSON.stringify(moderateur.session)]);
  await pAdm.goto(`${BASE}/admin`, { waitUntil: "load" });
  const cloche = pAdm.getByRole("button", { name: /Notifications/ });
  await cloche.waitFor({ timeout: 15000 });
  await pAdm.waitForTimeout(1500);
  const libelleAvant = (await cloche.getAttribute("aria-label")) ?? "";
  verifier("Cloche affichée avec le nombre à traiter", new RegExp(`${base0.a + base0.s} commentaire`).test(libelleAvant), libelleAvant);
  // Un visiteur dépose un commentaire pendant que le modérateur est connecté
  const texteNotif = `Nouveau commentaire pour la notification, ${MARQUE}.`;
  await api("/api/comments", { methode: "POST", corps: corps(50, { contenu: texteNotif, nom: "Visiteuse Notif" }) });
  const toast = pAdm.locator(".toast.show");
  const apparu = await toast.filter({ hasText: /Nouveau commentaire de Visiteuse Notif/ }).waitFor({ timeout: 45000 }).then(() => true).catch(() => false);
  verifier("Alerte « Nouveau commentaire » à l'écran (≤ 45 s)", apparu);
  verifier("Titre de l'onglet avec le nombre en attente", /^\(\d+\) /.test(await pAdm.title()), await pAdm.title());
  await cloche.click();
  const panneau = pAdm.getByRole("dialog", { name: "Commentaires à modérer" });
  verifier("Panneau : le nouveau commentaire est listé", (await panneau.innerText()).includes("Visiteuse Notif"));
  await pAdm.screenshot({ path: path.join(CAPTURES, "cloche-ordinateur.png") });
  await panneau.getByRole("link", { name: "Ouvrir la gestion des commentaires" }).click();
  await pAdm.getByText(texteNotif).first().waitFor({ timeout: 15000 }).catch(() => {});
  verifier("Accès direct à la gestion, onglet En attente", pAdm.url().includes("/admin/commentaires") && (await pAdm.locator("body").innerText()).includes(texteNotif));
  // Lien « signalés » → onglet Signalés
  await pAdm.goto(`${BASE}/admin/commentaires?onglet=signale`, { waitUntil: "load" });
  await pAdm.waitForTimeout(2500);
  verifier("Ouverture directe sur l'onglet Signalés", (await pAdm.locator("body").innerText()).includes("Commentaire fictif signalé"));
  // Approuver depuis la gestion met la pastille à jour
  await pAdm.goto(`${BASE}/admin/commentaires?onglet=en_attente`, { waitUntil: "load" });
  await pAdm.getByText(texteNotif).first().waitFor({ timeout: 15000 });
  const avantN = Number(((await cloche.getAttribute("aria-label")) ?? "").match(/(\d+) commentaire/)?.[1] ?? -1);
  await pAdm.locator("article", { hasText: texteNotif }).getByRole("button", { name: /Approuver/ }).click();
  await pAdm.waitForTimeout(2500);
  const apresN = Number(((await cloche.getAttribute("aria-label")) ?? "").match(/(\d+) commentaire/)?.[1] ?? 0);
  verifier("Pastille mise à jour après approbation", apresN === avantN - 1, `${avantN} → ${apresN}`);
  // Téléphone : la cloche et son panneau tiennent dans l'écran
  await pAdm.setViewportSize({ width: 390, height: 844 });
  await pAdm.goto(`${BASE}/admin`, { waitUntil: "load" });
  await cloche.waitFor({ timeout: 15000 });
  await cloche.click();
  const boite = await pAdm.getByRole("dialog", { name: "Commentaires à modérer" }).boundingBox();
  verifier("Panneau lisible sur téléphone", boite && boite.x >= 0 && boite.x + boite.width <= 390);
  await pAdm.screenshot({ path: path.join(CAPTURES, "cloche-telephone.png") });

  // ===================================================================
  titre("6. Historique (journal d'audit)");
  const hist = await api(`/api/comments/${cV.id}/historique`, { token: chef.token });
  const actions = (hist.j.historique ?? []).map((e) => e.action);
  verifier("Historique : approbation puis modification", hist.s === 200 && actions.includes("moderation_commentaire") && actions.includes("modification_commentaire"), actions.join(", "));
  const decision = hist.j.historique?.find((e) => e.action === "moderation_commentaire");
  verifier("Décision tracée : qui, quand, statut avant → après", decision?.acteur === "Modérateur Fictif" && decision?.details?.statut_avant === "en_attente" && decision?.details?.statut_apres === "approuve");
  const histSup = await api(`/api/comments/${cL.id}/historique`, { token: chef.token });
  verifier("Commentaire supprimé : son historique reste consultable", (histSup.j.historique ?? []).some((e) => e.action === "suppression_commentaire"));
  verifier("Modérateur : historique refusé (direction seule)", (await api(`/api/comments/${cV.id}/historique`, { token: moderateur.token })).s === 403);
  verifier("Sans compte : historique refusé", (await api(`/api/comments/${cV.id}/historique`)).s === 401);
  // Bouton « Historique » à l'écran (session de la rédaction en chef)
  await pAdm.setViewportSize({ width: 1280, height: 800 });
  await pAdm.evaluate(([t, s]) => { localStorage.setItem("d30_token", t); localStorage.setItem("d30_session", s); }, [chef.token, JSON.stringify(chef.session)]);
  await pAdm.goto(`${BASE}/admin/commentaires?onglet=approuve`, { waitUntil: "load" });
  await pAdm.getByText(corrige).first().waitFor({ timeout: 15000 });
  await pAdm.locator("article", { hasText: corrige }).getByRole("button", { name: "Historique" }).click();
  await pAdm.waitForTimeout(1500);
  const texteHist = await pAdm.locator("article", { hasText: corrige }).innerText();
  verifier("Bouton Historique : actions lisibles à l'écran", /Commentaire approuvé \(était en attente\)/.test(texteHist) && /Texte modifié/.test(texteHist));
  await pAdm.locator("article", { hasText: corrige }).screenshot({ path: path.join(CAPTURES, "historique.png") });
  await pAdm.close();

  // ===================================================================
  titre("7. Formulaire sur téléphone, tablette, ordinateur");
  for (const [nom, largeur, hauteur] of [["téléphone", 390, 844], ["tablette", 820, 1180], ["ordinateur", 1366, 900]]) {
    const p = await nav.newPage({ userAgent: UA, viewport: { width: largeur, height: hauteur }, isMobile: largeur < 800, hasTouch: largeur < 1000 });
    await p.goto(`${BASE}/article/${slug}`, { waitUntil: "load" });
    const zone = p.locator("textarea").first();
    await zone.scrollIntoViewIfNeeded();
    const b = await zone.boundingBox();
    const debord = await p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    const bouton = await p.getByRole("button", { name: /envoyer/i }).first().boundingBox();
    verifier(`${nom} (${largeur}px) : formulaire entier, sans débordement`, b && b.width > 200 && b.x >= 0 && b.x + b.width <= largeur && debord <= 0 && bouton && bouton.height >= 40,
      `débord ${debord}px, bouton ${Math.round(bouton?.height ?? 0)}px`);
    await p.locator("#titre-commentaires").scrollIntoViewIfNeeded();
    await p.screenshot({ path: path.join(CAPTURES, `formulaire-${nom}.png`) });
    await p.close();
  }

  // ===================================================================
  titre("8. Clic sur une alerte (notification push)");
  // Envois fictifs : lien enregistré avec une autre adresse, et lien piégé
  const [envoi] = await q(`INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
    VALUES ('politique', 'Alerte fictive', 'Chapô fictif pour tester le clic.', $1, false, 'envoye') RETURNING id`, [`http://localhost:3000/article/${slug}`]);
  const clic = await fetch(`${BASE}/api/push/clic?envoi=${envoi.id}`, { redirect: "manual" });
  verifier("Clic : redirection relative vers l'article", clic.status === 302 && clic.headers.get("location") === `/article/${slug}`, clic.headers.get("location") ?? "");
  const [piege] = await q(`INSERT INTO push_envois (rubrique, titre, chapo_140, lien, urgent, statut)
    VALUES ('politique', 'Alerte piégée', 'Chapô fictif avec lien extérieur.', 'https://evil.example/piege', false, 'envoye') RETURNING id`);
  const clicPiege = await fetch(`${BASE}/api/push/clic?envoi=${piege.id}`, { redirect: "manual" });
  verifier("Lien extérieur en base : jamais de sortie du site", clicPiege.headers.get("location") === "/piege", clicPiege.headers.get("location") ?? "");
} catch (e) {
  verifier("Recette exécutée jusqu'au bout", false, e.message);
} finally {
  await nav.close();
  await db.end();
  const ko = resultats.filter((r) => !r.ok);
  console.log(`\nBILAN RECETTE : ${resultats.length - ko.length}/${resultats.length} vérifications réussies`);
  if (ko.length) {
    console.log("Échecs :\n" + ko.map((r) => `  · [${r.section}] ${r.nom}`).join("\n"));
    process.exitCode = 1;
  }
  console.log(`Captures : ${CAPTURES}`);
}
