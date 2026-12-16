#!/usr/bin/env node
// =====================================================================
// DESTINÉES30.NET — CLI de migration
// Usage : DATABASE_URL=postgresql://... node scripts/migrate.mjs
// =====================================================================
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { migrer } from "./lib/migrate.mjs";

let url = process.env.DATABASE_URL;
if (!url) {
  console.error("ERREUR: DATABASE_URL manquante.");
  process.exit(1);
}

// Certificat racine Supabase (certs/prod-ca-2021.crt) : nécessaire pour
// sslmode=verify-full, Node ne connaissant pas cette autorité.
const CA_SUPABASE = fileURLToPath(new URL("../certs/prod-ca-2021.crt", import.meta.url));
if (/sslmode=verify-(full|ca)/.test(url) && !/sslrootcert=/.test(url) && fs.existsSync(CA_SUPABASE)) {
  url += `&sslrootcert=${encodeURIComponent(CA_SUPABASE)}`;
}

const pool = new pg.Pool({ connectionString: url, max: 1 });
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const appliquees = await migrer(client, (sql) => client.query(sql));
    await client.query("COMMIT");
    console.log(
      appliquees.length
        ? `Migrations appliquées : ${appliquees.join(", ")}`
        : "Base déjà à jour.",
    );
  } catch (e) {
    await client.query("ROLLBACK");
    throw e;
  } finally {
    client.release();
  }
} finally {
  await pool.end();
}
