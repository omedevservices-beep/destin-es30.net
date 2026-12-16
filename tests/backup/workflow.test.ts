// =====================================================================
// REVUE v2 — point3 : le workflow de sauvegarde quotidienne doit
//   · installer Node (setup-node) + npm ci (backup-medias en a besoin),
//   · vérifier pg_dump ↔ version du serveur Supabase,
//   · SURVIVRE à un échec d'export médias sans perdre le dump,
//     tout en gardant le workflow EN ÉCHEC,
//   · stocker HORS du projet Supabase (S3 compatible : R2/B2/Wasabi…),
//   · alerter en cas d'échec.
// Test statique sur le YAML (l'exécution GH Actions est simulée par
// scripts/verifier-workflow.sh — runner absent du sandbox).
// =====================================================================
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const yaml = readFileSync(".github/workflows/backup.yml", "utf8");

describe("Workflow de sauvegarde (revue v2, point3)", () => {
  it("setup-node + npm ci (l'export médias doit pouvoir s'exécuter)", () => {
    expect(yaml).toContain("actions/setup-node");
    expect(yaml).toMatch(/npm\s+ci/);
  });

  it("contrôle de version pg_dump vs serveur Supabase", () => {
    expect(yaml).toContain("server_version"); // version interrogée sur le serveur
    expect(yaml).toMatch(/pg_dump --version/);
    expect(yaml).toMatch(/MAJ_DUMP|version_dump/); // comparaison des versions majeures
  });

  it("échec médias : continue-on-error, dump téléversé, puis workflow en échec", () => {
    //1. l'étape médias ne casse pas la séquence immédiate…
    expect(yaml).toMatch(/continue-on-error:\s*true/);
    //2. …mais le dump part quand même (condition sur STAMP, pas sur succès global)
    expect(yaml).toMatch(/if:[\s\S]*env\.STAMP/);
    //3. …et l'échec médias reste un ÉCHEC du job (étape dédiée)
    expect(yaml).toMatch(/steps\.medias\.outcome\s*==\s*'failure'/);
    //4. alerte finale conservée
    expect(yaml).toMatch(/if:\s*failure\(\)/);
  });

  it("stockage externe S3 (hors projet Supabase), plus de bucket Storage interne", () => {
    expect(yaml).toContain("S3_BUCKET");
    expect(yaml).toMatch(/aws\s+s3\s+cp/);
    expect(yaml).not.toContain("SAUVEGARDES_BUCKET_URL"); // ancien bucket Supabase retiré
    expect(yaml).not.toContain("/storage/v1/object/"); // endpoint Storage Supabase retiré
  });

  it("pg_dump conserve les privilèges (pas de --no-privileges)", () => {
    expect(yaml).not.toContain("--no-privileges");
  });
});
