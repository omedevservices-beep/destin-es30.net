// =====================================================================
// /api/mots-cles — GET (public) · POST (rédaction : DG+REC+journaliste
// — RLS est_redaction).
// =====================================================================
import { anon, avecRole } from "@/lib/server/db";
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { schemaMotCle } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function GET(): Promise<Response> {
  try {
    const lignes = await anon((c) =>
      c.query(`SELECT id, libelle FROM mots_cles ORDER BY libelle`),
    );
    return json({ motsCles: lignes.rows });
  } catch (e) {
    return versHttp(e);
  }
}

export async function POST(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const parsed = schemaMotCle.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);

    const libelle = parsed.data.libelle.toLowerCase();
    const lignes = await avecRole({ role: "authenticated", sub: session.sub }, (c) =>
      c.query<{ id: string; libelle: string }>(
        `INSERT INTO mots_cles (libelle) VALUES ($1) RETURNING id, libelle`,
        [libelle],
      ),
    );

    return json({ motCle: lignes.rows[0] }, 201);
  } catch (e) {
    return versHttp(e);
  }
}
