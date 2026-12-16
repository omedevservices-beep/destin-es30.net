// Tests unitaires du compteur de vues fiable (src/lib/server/vues.ts) :
// jeton signé, délai de lecture minimal, expiration, robots, empreinte.
import { beforeAll, describe, expect, it } from "vitest";
import { DELAI_MIN_MS, DUREE_MAX_MS, empreinteVisiteur, estRobot, jetonVue, verifierJeton } from "@/lib/server/vues";

beforeAll(() => {
  process.env.VUES_SECRET = "s".repeat(64); // secret de test uniquement
});

const CHROME = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

describe("jeton de lecture", () => {
  it("accepte un jeton valide après le délai minimal", () => {
    const j = jetonVue("mon-article", 1_000_000)!;
    expect(verifierJeton("mon-article", j.jeton, j.t, 1_000_000 + DELAI_MIN_MS + 1)).toBe("ok");
  });
  it("refuse un envoi trop rapide (lecture < 5 s)", () => {
    const j = jetonVue("mon-article", 1_000_000)!;
    expect(verifierJeton("mon-article", j.jeton, j.t, 1_000_000 + 1_000)).toBe("trop_tot");
  });
  it("refuse un jeton périmé", () => {
    const j = jetonVue("mon-article", 1_000_000)!;
    expect(verifierJeton("mon-article", j.jeton, j.t, 1_000_000 + DUREE_MAX_MS + 1)).toBe("expire");
  });
  it("refuse un jeton d'un autre article ou une heure falsifiée", () => {
    const j = jetonVue("mon-article", 1_000_000)!;
    expect(verifierJeton("autre-article", j.jeton, j.t, 1_100_000)).toBe("invalide");
    expect(verifierJeton("mon-article", j.jeton, j.t - 60_000, 1_100_000)).toBe("invalide");
    expect(verifierJeton("mon-article", "z".repeat(64), j.t, 1_100_000)).toBe("invalide");
  });
  it("désactive le comptage sans secret (échec fermé)", () => {
    const avant = process.env.VUES_SECRET;
    process.env.VUES_SECRET = "";
    expect(jetonVue("mon-article")).toBeNull();
    expect(empreinteVisiteur("1.2.3.4", CHROME, "2026-12-16")).toBeNull();
    process.env.VUES_SECRET = avant;
  });
});

describe("robots et empreinte", () => {
  it("reconnaît les robots et clients automatisés", () => {
    for (const ua of [null, "", "curl/8.4.0", "python-requests/2.31", "Googlebot/2.1", "HeadlessChrome/120", "facebookexternalhit/1.1"]) {
      expect(estRobot(ua)).toBe(true);
    }
    expect(estRobot(CHROME)).toBe(false);
  });
  it("empreinte : stable dans la journée, change le lendemain, jamais l'IP en clair", () => {
    const a = empreinteVisiteur("41.243.1.2", CHROME, "2026-12-16")!;
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toContain("41.243");
    expect(empreinteVisiteur("41.243.1.2", CHROME, "2026-12-16")).toBe(a);
    expect(empreinteVisiteur("41.243.1.2", CHROME, "2026-12-17")).not.toBe(a);
  });
});
