// =====================================================================
// POST /api/auth/inscription — création d'un compte lecteur (requis
// pour déposer un commentaire : POST /api/comments = connecté seul).
// Crée le compte (GoTrue ou local) + le profil au rôle « lecteur ».
// =====================================================================
import { erreurZod, json, versHttp } from "@/lib/server/http";
import { inscrireLecteur, modeAuth } from "@/lib/server/auth";
import { schemaInscription } from "@/lib/server/zod";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    const parsed = schemaInscription.safeParse(await requete.json().catch(() => null));
    if (!parsed.success) return erreurZod(parsed.error.issues);
    const { email, mot_de_passe, nom_complet } = parsed.data;

    const resultat = await inscrireLecteur(email.trim(), mot_de_passe, nom_complet.trim());
    if (resultat.confirmationRequise) {
      return json({
        ok: true,
        confirmationRequise: true,
        message: "Confirmez votre e-mail puis connectez-vous.",
      });
    }
    return json(
      {
        token: resultat.token,
        session: {
          id: resultat.id ?? "",
          email: email.trim(),
          nom_complet: nom_complet.trim(),
          role: "lecteur",
        },
        mode: modeAuth(),
      },
      201,
    );
  } catch (e) {
    return versHttp(e);
  }
}
