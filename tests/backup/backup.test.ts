// =====================================================================
// REVUE v2 — point4 : backup.sh doit ÉCHOUSER (code non nul) si
// l'export des médias échoue — jamais de dump « réussi » sans ses
// médias. (Le correctif a été posé sur scripts/backup.sh au point1 —
// même fichier — ce test verrouille le comportement ; la comparaison
// ancien/nouveau script est exécutée dans la démonstration de revue.)
// =====================================================================
import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// backup.sh appelle psql et pg_dump : sur un poste qui ne les a pas (Windows
// sans client PostgreSQL), le script échouerait AVANT l'étape médias et le
// test ne prouverait rien. Il est alors ignoré, avec la raison affichée ;
// il s'exécute en CI et sous Linux/WSL, où ces outils sont présents.
function outilsPostgresPresents(): boolean {
  try {
    execFileSync("bash", ["-c", "command -v psql && command -v pg_dump"], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

describe.skipIf(!outilsPostgresPresents())("backup.sh — échec de l'export médias = échec complet (point4)", () => {
  it("sortie non nul quand le bucket est injoignable", () => {
    const dossier = mkdtempSync(join(tmpdir(), "backup-echec-"));
    let code = 0;
    let stderr = "";
    try {
      execFileSync("bash", [join(process.cwd(), "scripts", "backup.sh")], {
        encoding: "utf8",
        env: {
          ...process.env,
          DATABASE_URL: "postgresql://postgres@127.0.0.1:5433/destinees30",
          BACKUP_DIR: dossier,
          // bucket injoignable : l'export doit faire échouer le script
          NEXT_PUBLIC_SUPABASE_URL: "http://127.0.0.1:9",
          SUPABASE_SERVICE_ROLE_KEY: "cle-invalide",
        },
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch (e) {
      code = (e as { status?: number }).status ?? 1;
      stderr = String((e as { stderr?: string }).stderr ?? "");
    }
    expect(code).not.toBe(0); // le script a bien échoué
    expect(stderr + " ").toContain("échec"); // message du script médias
  }, 60_000);
});
