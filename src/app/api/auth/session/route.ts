// =====================================================================
// GET /api/auth/session — profil à jour du connecté (Bearer).
// Permet à l'UI de (re)vérifier la session et d'afficher le rôle.
// =====================================================================
import { erreur, json, versHttp } from "@/lib/server/http";
import { sessionExigee } from "@/lib/server/jwt";
import { profilDe } from "@/lib/server/auth";

export const runtime = "nodejs";

export async function GET(requete: Request): Promise<Response> {
  try {
    const session = await sessionExigee(requete);
    const profil = await profilDe(session.sub);
    if (!profil || !profil.actif) return erreur("Session invalide", 401);
    return json({
      session: {
        id: profil.id,
        nom_complet: profil.nom_complet,
        email: profil.email,
        role: profil.role,
      },
    });
  } catch (e) {
    return versHttp(e);
  }
}
