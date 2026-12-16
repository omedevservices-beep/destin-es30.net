// =====================================================================
// /api/cron/backup — POST (secret x-cron-secret).
// NE LANCE PLUS pg_dump (interdit sur Vercel : pas de binaire, et la
// sauvegarde de production n'appartient pas à l'application) :
//   · prod      → sauvegardes Supabase (PITR/Backups) ou
//                 workflow .github/workflows/backup.yml
//                 (chiffré, stockage externe, rétention30 j)
//   · local     → npm run backup (scripts/backup.sh)
// =====================================================================
import { erreur, json } from "@/lib/server/http";
import { secretCronValide } from "@/lib/server/cron-secret";

export const runtime = "nodejs";

export async function POST(requete: Request): Promise<Response> {
  try {
    if (!secretCronValide(requete)) return erreur("Secret de cron invalide", 401);

    return json(
      {
        sauvegarde: false,
        code: "SAUVEGARDE_DEPLACEE",
        erreur:
          "pg_dump n'est plus exécuté depuis l'API. La sauvegarde de production est externalisée.",
        procédure: [
          "Supabase : Dashboard → Database → Backups (PITR ou sauvegardes planifiées)",
          "GitHub Actions : .github/workflows/backup.yml (pg_dump chiffré, rétention30 j)",
          "Local : npm run backup → scripts/backup.sh",
        ],
      },
      501,
    );
  } catch (e) {
    return erreur(String(e), 500);
  }
}
