// Liste du back-office : les brouillons restent visibles au-delà de 50 articles
// publiés (anomalie du 2026-12-31 : compteur à 2, liste des brouillons vide).
import { readFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { chargerTousLesArticles } from "@/lib/articles-admin";

const article = (n: number, statut: string) => ({ id: `id-${n}`, slug: `article-${n}`, statut });

/** Imite l'API : publiés d'abord, 50 par page au plus. */
function simulerAPI(base: { id: string }[]) {
  const appels = vi.fn(async (adresse: string | URL | Request) => {
    const q = new URL(String(adresse), "http://site").searchParams;
    const limite = Number(q.get("limite"));
    const debut = (Number(q.get("page")) - 1) * limite;
    expect(limite).toBeLessThanOrEqual(50);
    return new Response(JSON.stringify({ articles: base.slice(debut, debut + limite) }), { status: 200, headers: { "content-type": "application/json" } });
  });
  vi.stubGlobal("fetch", appels);
  return appels;
}

afterEach(() => vi.unstubAllGlobals());

describe("liste complète des articles", () => {
  it("50 publiés + 2 brouillons : les deux brouillons sont dans la liste", async () => {
    simulerAPI([...Array.from({ length: 50 }, (_, i) => article(i, "publie")), article(50, "brouillon"), article(51, "brouillon")]);
    const r = await chargerTousLesArticles();
    expect(r.ok && r.articles.length).toBe(52);
    expect(r.ok && r.articles.filter((a) => a.statut === "brouillon").map((a) => a.id)).toEqual(["id-50", "id-51"]);
  });
  it("s'arrête à la dernière page", async () => {
    const appels = simulerAPI(Array.from({ length: 50 }, (_, i) => article(i, "publie")));
    await chargerTousLesArticles();
    expect(appels).toHaveBeenCalledTimes(2);
  });
  it("erreur du serveur : signalée, jamais une liste incomplète sans message", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ erreur: "panne" }), { status: 500 }));
    expect((await chargerTousLesArticles()).ok).toBe(false);
  });
  it("le tableau de bord ouvre directement le filtre Brouillons", () => {
    const src = readFileSync(path.resolve(__dirname, "../../src/app/admin/page.tsx"), "utf8");
    expect(src.match(/href: "\/admin\/articles\?statut=brouillon"/g)).toHaveLength(2);
  });
});
