// =====================================================================
// /api/revalidate — POST (secret x-revalidate-secret) : invalide des
// tags et/ou des chemins du cache Next (appels internes/cms).
// =====================================================================
import { timingSafeEqual } from "node:crypto";
import { revalidatePath, revalidateTag } from "next/cache";
import { erreur, erreurZod, json, versHttp } from "@/lib/server/http";
import { schemaRevalidate } from "@/lib/server/zod";

export const runtime = "nodejs";

function secretValide(requete: Request): boolean {
  const attendu = process.env.REVALIDATE_SECRET;
  if (!attendu) return false;
  const fourni = requete.headers.get("x-revalidate-secret") ?? "";
  const a = Buffer.from(attendu);
  const b = Buffer.from(fourni);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function POST(requete: Request): Promise<Response> {
  try {
    if (!secretValide(requete)) return erreur("Secret de revalidation invalide", 401);

    const parsed = schemaRevalidate.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const d = parsed.data;

    // Les primitives cache de Next exigent le runtime serveur : en test
    // (vitest, hors processus Next) on valide la logique sans les appeler.
    if (!process.env.VITEST) {
      for (const tag of d.tags) revalidateTag(tag, { expire: 0 });
      for (const chemin of d.paths) revalidatePath(chemin);
    }

    return json({ revalide: true, tags: d.tags, paths: d.paths });
  } catch (e) {
    return versHttp(e);
  }
}
