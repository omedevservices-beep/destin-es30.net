#!/usr/bin/env node
// =====================================================================
// DESTINÉES30.NET — PRÉPRODUCTION (environnement de test séparé)
//
// Principe : chaque changement est essayé ici AVANT la production, sur
// une copie isolée du site, avec une base PostgreSQL locale remplie de
// données fictives. Aucune clé, aucune base, aucun stockage de la
// production n'est accessible depuis la préproduction (garde-fous plus
// bas : le script refuse de travailler si une valeur de production est
// présente).
//
// Organisation :
//   · copie de travail séparée : ../destinees30-preprod (git worktree,
//     sur un commit précis, jamais poussée) avec son propre .env ;
//   · base : cluster PostgreSQL 17 dans WSL (scripts/preprod/pg-wsl.sh),
//     127.0.0.1:5434, base « destinees30_preprod » ;
//   · site : http://127.0.0.1:3200 (next start), connexion par comptes
//     locaux (AUTH_MODE=local), médias stockés dans media-preprod/.
//
// Commandes (depuis le dossier de l'application) :
//   node scripts/preprod/preprod.mjs installer      copie + .env + dépendances
//   node scripts/preprod/preprod.mjs base           (re)crée la base fictive
//   node scripts/preprod/preprod.mjs construire [ref]  met la copie sur ref et compile
//   node scripts/preprod/preprod.mjs demarrer       lance le site de préproduction
// =====================================================================
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPIE = path.resolve(APP, "..", "destinees30-preprod");
const ENV_COPIE = path.join(COPIE, ".env");
const PORT_SITE = 3200;
const PORT_PG = 5434;
const BASE = "destinees30_preprod";
const WSL = ["-d", "Ubuntu", "-u", "omedev", "--"];

// ---------------------------------------------------------------------
// Lecture du .env de la préproduction (format CLE=valeur, sans export)
// ---------------------------------------------------------------------
function lireEnv(fichier) {
  const env = {};
  for (const ligne of readFileSync(fichier, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(ligne.trim());
    if (m) env[m[1]] = m[2];
  }
  return env;
}

// ---------------------------------------------------------------------
// Garde-fous : la préproduction ne doit JAMAIS voir la production
// ---------------------------------------------------------------------
export function verifierIsolement(env) {
  const erreurs = [];
  let hote = "";
  try {
    hote = new URL(env.DATABASE_URL ?? "").hostname;
  } catch {
    erreurs.push("DATABASE_URL illisible");
  }
  if (hote && hote !== "127.0.0.1" && hote !== "localhost") erreurs.push(`base non locale (${hote})`);
  for (const [cle, valeur] of Object.entries(env)) {
    if (/supabase\.(co|in)|pooler\.supabase|onrender\.com|destinees30\.net/i.test(valeur)) {
      erreurs.push(`${cle} pointe vers un service de production`);
    }
  }
  for (const cle of ["SUPABASE_SERVICE_ROLE_KEY", "NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_JWT_JWKS_URL", "VAPID_PRIVATE_KEY", "RENDER_API_KEY"]) {
    if (env[cle]) erreurs.push(`${cle} ne doit pas être renseignée en préproduction`);
  }
  if (env.AUTH_MODE !== "local") erreurs.push("AUTH_MODE doit valoir local");
  if (env.PUSH_SEND_MODE !== "mock") erreurs.push("PUSH_SEND_MODE doit valoir mock");
  if (erreurs.length) {
    console.error("REFUS — la préproduction n'est pas isolée :\n  · " + erreurs.join("\n  · "));
    process.exit(1);
  }
}

/** Chemin Windows → chemin WSL (/mnt/d/...). */
function versWsl(p) {
  const abs = path.resolve(p);
  return "/mnt/" + abs[0].toLowerCase() + abs.slice(2).replace(/\\/g, "/");
}

/** Exécute une commande en affichant sa sortie ; arrêt en cas d'échec. */
function executer(cmd, args, options = {}) {
  const r = spawnSync(cmd, args, { stdio: "inherit", shell: process.platform === "win32" && cmd === "npm", ...options });
  if (r.status !== 0) {
    console.error(`ÉCHEC : ${cmd} ${args.join(" ")}`);
    process.exit(r.status ?? 1);
  }
}

// ---------------------------------------------------------------------
// installer : copie de travail séparée + .env fictif + dépendances
// ---------------------------------------------------------------------
function installer() {
  if (!existsSync(COPIE)) {
    executer("git", ["-C", APP, "worktree", "add", "--detach", COPIE, "HEAD"]);
  }
  if (!existsSync(ENV_COPIE)) {
    const hex = (n) => randomBytes(n).toString("hex");
    const mdpPg = hex(24);
    const contenu = [
      "# PRÉPRODUCTION DESTINÉES30 — valeurs FICTIVES générées localement.",
      "# Aucune clé de production ne doit figurer ici (vérifié par preprod.mjs).",
      `DATABASE_URL=postgresql://preprod:${mdpPg}@127.0.0.1:${PORT_PG}/${BASE}`,
      `PREPROD_PG_MOT_DE_PASSE=${mdpPg}`,
      "AUTH_MODE=local",
      `SUPABASE_JWT_SECRET=${hex(32)}`,
      `VUES_SECRET=${hex(32)}`,
      `REVALIDATE_SECRET=${hex(16)}`,
      `CRON_SECRET=${hex(16)}`,
      "PUSH_SEND_MODE=mock",
      "MEDIA_LOCAL_DIR=public/uploads/medias",
      "BACKUP_DIR=backups-preprod",
      `NEXT_PUBLIC_SITE_URL=http://127.0.0.1:${PORT_SITE}`,
      `# Mot de passe commun des comptes fictifs (direction, rédaction, lecteur)`,
      `PREPROD_MOT_DE_PASSE=${randomBytes(12).toString("base64url")}Aa1!`,
      "",
    ].join("\n");
    writeFileSync(ENV_COPIE, contenu, { mode: 0o600 });
    console.log(">> .env de préproduction créé (valeurs fictives).");
  }
  verifierIsolement(lireEnv(ENV_COPIE));
  executer("npm", ["ci", "--no-audit", "--no-fund"], { cwd: COPIE });
  console.log(`>> Copie de préproduction prête : ${COPIE}`);
}

// ---------------------------------------------------------------------
// base : démarre PostgreSQL (WSL), recrée la base, migre, remplit
// ---------------------------------------------------------------------
async function base() {
  const env = lireEnv(ENV_COPIE);
  verifierIsolement(env);
  // Le mot de passe n'est transmis que par l'entrée standard
  const pg = spawnSync("wsl", [...WSL, "bash", versWsl(path.join(APP, "scripts/preprod/pg-wsl.sh")), "demarrer"], {
    input: env.PREPROD_PG_MOT_DE_PASSE,
    stdio: ["pipe", "inherit", "inherit"],
  });
  if (pg.status !== 0) process.exit(pg.status ?? 1);

  // Le module pg est celui de la copie de préproduction
  const pgLib = createRequire(path.join(COPIE, "package.json"))("pg");
  const url = new URL(env.DATABASE_URL);
  const admin = new pgLib.Client({ host: url.hostname, port: Number(url.port), user: url.username, password: decodeURIComponent(url.password), database: "postgres" });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS ${BASE} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${BASE}`);
  await admin.end();
  console.log(`>> Base ${BASE} recréée (vide).`);

  // Migrations : exactement les mêmes fichiers que la production
  executer("node", [path.join(COPIE, "scripts", "migrate.mjs")], { cwd: COPIE, env: { ...process.env, DATABASE_URL: env.DATABASE_URL } });
  // Données fictives
  executer("node", [path.join(APP, "scripts", "preprod", "donnees-fictives.mjs")], {
    cwd: COPIE,
    env: { ...process.env, DATABASE_URL: env.DATABASE_URL, PREPROD_MOT_DE_PASSE: env.PREPROD_MOT_DE_PASSE },
  });
}

// ---------------------------------------------------------------------
// construire : place la copie sur une révision et compile
// ---------------------------------------------------------------------
function construire(ref = "developpement") {
  verifierIsolement(lireEnv(ENV_COPIE));
  const avant = readFileSync(path.join(COPIE, "package-lock.json"), "utf8");
  executer("git", ["-C", COPIE, "checkout", "-q", "--detach", ref]);
  if (readFileSync(path.join(COPIE, "package-lock.json"), "utf8") !== avant) {
    executer("npm", ["ci", "--no-audit", "--no-fund"], { cwd: COPIE });
  }
  const rev = execFileSync("git", ["-C", COPIE, "rev-parse", "--short", "HEAD"]).toString().trim();
  console.log(`>> Compilation de la préproduction sur ${ref} (${rev})…`);
  executer("npm", ["run", "build"], { cwd: COPIE });
}

// ---------------------------------------------------------------------
// demarrer : lance le site de préproduction (premier plan)
// ---------------------------------------------------------------------
function demarrer() {
  verifierIsolement(lireEnv(ENV_COPIE));
  console.log(`>> Préproduction : http://127.0.0.1:${PORT_SITE}`);
  const p = spawn("npx", ["next", "start", "-p", String(PORT_SITE), "-H", "127.0.0.1"], { cwd: COPIE, stdio: "inherit", shell: true });
  p.on("exit", (code) => process.exit(code ?? 0));
}

const [commande, arg] = process.argv.slice(2);
switch (commande) {
  case "installer": installer(); break;
  case "base": await base(); break;
  case "construire": construire(arg); break;
  case "demarrer": demarrer(); break;
  default:
    console.log("Usage : node scripts/preprod/preprod.mjs installer|base|construire [ref]|demarrer");
    process.exit(2);
}
