#!/usr/bin/env node
// =====================================================================
// backup-medias.mjs — export / import du bucket Supabase « medias ».
//
//   Export : node scripts/backup-medias.mjs export <dossier>
//   Import : node scripts/backup-medias.mjs import <dossier>
//
// Variables : NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY
// (jamais de secret en dur). Utilisé par .github/workflows/backup.yml
// et par scripts/backup.sh (si variables présentes).
// Appels REST directs (API Storage) — aucun SDK : compatible Node18+,
// sans dépendance WebSocket (supabase-js exige Node22+ ou « ws »).
// PAGINATION : l'API renvoie au plus1000 objets par appel — on boucle
// avec un offset tant que la page est pleine (revue v2, point4).
// Les fichiers sont écrits/lu tels quels : l'archivage chiffré est fait
// par l'appelant (age dans le workflow).
// =====================================================================
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const BUCKET = "medias";
const LIMITE = 1000; // plafond réel de l'API Storage par appel

function config() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const cle = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !cle) {
    console.error(
      "Variables manquantes : NEXT_PUBLIC_SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY requises.",
    );
    process.exit(2);
  }
  return { base: url.replace(/\/$/, ""), cle };
}

function entetes(cle) {
  return { apikey: cle, authorization: `Bearer ${cle}` };
}

/** GET/POST JSON → { data } ou throw (message serveur). */
async function api(cle, base, methode, chemin, corps, entetesSupp = {}) {
  const reponse = await fetch(`${base}/storage/v1/${chemin}`, {
    method: methode,
    headers: {
      ...entetes(cle),
      ...(corps ? { "content-type": "application/json" } : {}),
      ...entetesSupp,
    },
    body: corps ? JSON.stringify(corps) : undefined,
  });
  if (!reponse.ok) {
    let message = `HTTP ${reponse.status}`;
    try {
      const err = await reponse.json();
      message = err.message || err.error || message;
    } catch { /* corps non JSON */ }
    throw new Error(`${chemin} : ${message}`);
  }
  return reponse;
}

function enc(chemin) {
  return chemin.split("/").map(encodeURIComponent).join("/");
}

/** Liste récursive de tous les objets du bucket, PAGINÉE (point4). */
async function lister(cle, base, dossier = "") {
  const chemins = [];
  let offset = 0;
  for (;;) {
    const reponse = await api(cle, base, "POST", `object/list/${BUCKET}`, {
      prefix: dossier,
      limit: LIMITE,
      offset,
      sortBy: { column: "name", order: "asc" },
    });
    const page = await reponse.json();
    if (!Array.isArray(page)) throw new Error(`list(${dossier}) : réponse inattendue`);
    for (const objet of page) {
      const complet = dossier ? `${dossier}/${objet.name}` : objet.name;
      if (objet.id === null) {
        // sous-dossier : récursion (sa propre pagination)
        chemins.push(...(await lister(cle, base, complet)));
      } else {
        chemins.push(complet);
      }
    }
    offset += page.length;
    if (page.length < LIMITE) break; // dernière page atteinte
  }
  return chemins;
}

async function exporter(dossier) {
  const { base, cle } = config();
  await mkdir(dossier, { recursive: true });
  const chemins = await lister(cle, base);
  for (const chemin of chemins) {
    const reponse = await api(cle, base, "GET", `object/${BUCKET}/${enc(chemin)}`);
    const cible = path.join(dossier, chemin);
    await mkdir(path.dirname(cible), { recursive: true });
    await writeFile(cible, Buffer.from(await reponse.arrayBuffer()));
  }
  console.log(`medias: ${chemins.length} objet(s) exporté(s) → ${dossier}`);
  return chemins.length;
}

async function dossiersLocaux(racine) {
  const resultat = [];
  async function parcourir(rel) {
    const abs = path.join(racine, rel);
    for (const entree of await readdir(abs, { withFileTypes: true })) {
      const sous = rel ? `${rel}/${entree.name}` : entree.name;
      if (entree.isDirectory()) await parcourir(sous);
      else resultat.push(sous);
    }
  }
  await parcourir("");
  return resultat;
}

async function importer(dossier) {
  const { base, cle } = config();
  const fichiers = await dossiersLocaux(dossier);
  for (const fichier of fichiers) {
    const contenu = await readFile(path.join(dossier, fichier));
    const reponse = await fetch(`${base}/storage/v1/object/${BUCKET}/${enc(fichier)}`, {
      method: "POST",
      headers: { ...entetes(cle), "content-type": "application/octet-stream", "x-upsert": "true" },
      body: contenu,
    });
    if (!reponse.ok) {
      let message = `HTTP ${reponse.status}`;
      try {
        const err = await reponse.json();
        message = err.message || message;
      } catch { /* corps non JSON */ }
      throw new Error(`upload(${fichier}) : ${message}`);
    }
  }
  console.log(`medias: ${fichiers.length} objet(s) importé(s) depuis ${dossier}`);
  return fichiers.length;
}

const [mode, dossier] = process.argv.slice(2);
if (!mode || !dossier || (mode !== "export" && mode !== "import")) {
  console.error("usage: backup-medias.mjs <export|import> <dossier>");
  process.exit(2);
}
try {
  if (mode === "export") await exporter(dossier);
  else await importer(dossier);
} catch (e) {
  console.error(`échec: ${e.message}`);
  process.exit(1);
}
