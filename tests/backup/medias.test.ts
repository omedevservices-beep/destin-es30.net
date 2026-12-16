// =====================================================================
// REVUE v2 — point4 : l'export des médias doit PAGINER la liste du
// bucket (l'API storage renvoie au plus1000 objets par appel : au-delà
// tout le reste était silencieusement perdu). Test boîte noire : un
// serveur HTTP mocke l'API Storage avec1050 objets (page1 pleine +
// page2) et on exécute le VRAI scripts/backup-medias.mjs.
// =====================================================================
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readdirSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const execFileAsync = promisify(execFile);

const TOTAL = 1050; // >1000 : impose une2e page
const noms = Array.from({ length: TOTAL }, (_, i) => `img-${String(i).padStart(4, "0")}.jpg`);

let serveur: Server;
let port = 0;

beforeAll(async () => {
  serveur = createServer((req, res) => {
    let brut = "";
    req.on("data", (c) => (brut += c));
    req.on("end", () => {
      if (req.method === "POST" && (req.url ?? "").startsWith("/storage/v1/object/list/medias")) {
        const corps = JSON.parse(brut || "{}") as { limit?: number; offset?: number; prefix?: string };
        const limit = corps.limit ?? 100;
        const offset = corps.offset ?? 0;
        // L'API Storage renvoie au plus `limit` objets (plafond réel :1000).
        const page = noms.slice(offset, offset + Math.min(limit, 1000)).map((name) => ({
          name,
          id: `id-${name}`,
          created_at: "2026-01-01T00:00:00Z",
          updated_at: "2026-01-01T00:00:00Z",
          last_accessed_at: "2026-01-01T00:00:00Z",
          metadata: { size: 12, mimetype: "image/jpeg", cacheControl: "public" },
        }));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(page));
        return;
      }
      if (req.method === "GET" && (req.url ?? "").startsWith("/storage/v1/object/medias/")) {
        const nom = decodeURIComponent((req.url ?? "").split("/storage/v1/object/medias/")[1]);
        res.writeHead(200, { "content-type": "application/octet-stream" });
        res.end(`contenu-${nom}`);
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ message: "introuvable", url: req.url }));
    });
  });
  await new Promise<void>((r) => serveur.listen(0, "127.0.0.1", () => r()));
  const adresse = serveur.address();
  port = typeof adresse === "object" && adresse ? adresse.port : 0;
});

afterAll(async () => {
  await new Promise<void>((r) => serveur.close(() => r()));
});

function compterFichiers(racine: string): number {
  let n = 0;
  for (const entree of readdirSync(racine, { withFileTypes: true })) {
    if (entree.isDirectory()) n += compterFichiers(join(racine, entree.name));
    else n += 1;
  }
  return n;
}

describe("backup-medias — pagination au-delà de1000 objets (revue v2, point4)", () => {
  it("exporte les1050 objets (2 pages), pas seulement la première", async () => {
    const dossier = mkdtempSync(join(tmpdir(), "medias-page-"));
    // execFile ASYNCHRONE : le mock tourne dans ce même process — un
    // execFileSync bloquerait son event-loop (délai garanti).
    const { stdout } = await execFileAsync(
      "node",
      [join(process.cwd(), "scripts", "backup-medias.mjs"), "export", dossier],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${port}`,
          SUPABASE_SERVICE_ROLE_KEY: "cle-de-test",
        },
      },
    );
    expect(stdout).toContain(`${TOTAL} objet(s) exporté(s)`);
    expect(compterFichiers(dossier)).toBe(TOTAL);
    // un échantillon de la page2 est bien présent
    expect(statSync(join(dossier, "img-1049.jpg")).size).toBeGreaterThan(0);
  }, 60_000);
});
