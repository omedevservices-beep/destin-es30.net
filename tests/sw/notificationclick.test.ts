// =====================================================================
// REVUE v2 — point7 : au clic sur une notification, l'ARTICLE s'ouvre
// MÊME si un onglet du site est déjà ouvert (l'ancien sw.js mettait
// simplement le focus sur le premier onglet — sans navigation).
// Test unitaire du service worker dans un contexte vm.
// =====================================================================
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import vm from "node:vm";

type ClientTest = {
  url: string;
  navigatee: string | null;
  focusAppelle: boolean;
  messages: unknown[];
  focus(): Promise<void>;
  navigate(url: string): Promise<void>;
  postMessage(m: unknown): void;
};

function chargerSw() {
  const source = readFileSync("public/sw.js", "utf8");
  const ecouteurs: Record<string, (e: unknown) => void> = {};
  const ouvertures: string[] = [];

  const client: ClientTest = {
    url: "https://destinees30.net/",
    navigatee: null,
    focusAppelle: false,
    messages: [],
    async focus() {
      this.focusAppelle = true;
    },
    async navigate(url: string) {
      this.navigatee = url;
    },
    postMessage(m: unknown) {
      this.messages.push(m);
    },
  };

  const self: Record<string, unknown> = {
    location: { origin: "https://destinees30.net" },
    skipWaiting() {},
    registration: { showNotification: async () => {} },
    clients: {
      claim: async () => {},
      matchAll: async () => [client],
      openWindow: async (url: string) => {
        ouvertures.push(url);
      },
    },
    addEventListener(type: string, fn: (e: unknown) => void) {
      ecouteurs[type] = fn;
    },
  };

  vm.runInNewContext(source, { self, console, URL }, { filename: "sw.js" });
  return { ecouteurs, client, ouvertures };
}

async function cliquer(ecouteurs: Record<string, (e: unknown) => void>, url: string) {
  let termine: Promise<unknown> = Promise.resolve();
  const ferme = vi.fn();
  const event = {
    notification: { close: ferme, data: { url } },
    waitUntil(p: Promise<unknown>) {
      termine = p;
    },
  };
  ecouteurs["notificationclick"](event);
  await termine;
  return ferme;
}

describe("Service Worker — clic sur notification (revue v2, point7)", () => {
  it("onglet déjà ouvert : la navigation va à l'ARTICLE (pas seulement le focus)", async () => {
    const { ecouteurs, client } = chargerSw();
    const ferme = await cliquer(ecouteurs, "/article/revue-v2");
    expect(ferme).toHaveBeenCalled();
    // L'onglet existant doit être conduit à l'article :
    // navigate(url) — ou à défaut un message vers la page.
    const cible = client.navigatee ?? (client.messages[0] as { url?: string } | undefined)?.url;
    expect(cible).toContain("/article/revue-v2");
  });

  it("aucun onglet ouvert : openWindow s'ouvre sur l'article", async () => {
    const source = readFileSync("public/sw.js", "utf8");
    const ecouteurs: Record<string, (e: unknown) => void> = {};
    const ouvertures: string[] = [];
    const self: Record<string, unknown> = {
      location: { origin: "https://destinees30.net" },
      skipWaiting() {},
      registration: { showNotification: async () => {} },
      clients: {
        claim: async () => {},
        matchAll: async () => [],
        openWindow: async (url: string) => {
          ouvertures.push(url);
        },
      },
      addEventListener(type: string, fn: (e: unknown) => void) {
        ecouteurs[type] = fn;
      },
    };
    vm.runInNewContext(source, { self, console, URL }, { filename: "sw.js" });
    await cliquer(ecouteurs, "/article/sans-onglet");
    expect(ouvertures.join()).toContain("/article/sans-onglet");
  });
});
