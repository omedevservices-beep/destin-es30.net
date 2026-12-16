// =====================================================================
// LOGIQUE PUSH — unitaire (pur, sans I/O) :
// troncature, sélection par rubrique/urgence, fréquence ≤1/h sauf
// Urgent, construction du message anti-doublon.
// =====================================================================
import { describe, expect, it } from "vitest";
import {
  FREQUENCE_MS,
  construireMessage,
  selectionnerDestinataires,
  statutDestinataire,
  tronquerChapo,
  type AbonnementPush,
  type EmissionPush,
} from "../../shared/logique-push";

const ab = (over: Partial<AbonnementPush> = {}): AbonnementPush => ({
  id: "a1",
  endpoint: "https://push.example.com/abc",
  p256dh: "cle",
  auth: "auth",
  rubriques: ["politique"],
  urgent: false,
  dernier_envoi_le: null,
  ...over,
});

const emission = (over: Partial<EmissionPush> = {}): EmissionPush => ({
  rubrique: "politique",
  urgent: false,
  titre: "Titre",
  chapo_140: "Chapô court",
  lien: "https://destinees30.net/article/x",
  message_id: "m1",
  ...over,
});

describe("tronquerChapo", () => {
  it("laisse passer un chapô court", () => {
    expect(tronquerChapo("Court chapô")).toBe("Court chapô");
  });
  it("tronque à140 caractères sans orphelin", () => {
    const long = "Mot ".repeat(80).trim(); //319 caractères
    const out = tronquerChapo(long);
    expect(out.length).toBeLessThanOrEqual(140);
    expect(out.endsWith("…")).toBe(true);
    expect(out.endsWith(" …")).toBe(false);
  });
});

describe("statutDestinataire", () => {
  const maintenant = new Date("2026-12-13T12:00:00Z");

  it("suit la rubrique → envoye", () => {
    expect(statutDestinataire(ab(), emission(), maintenant)).toBe("envoye");
  });
  it("rubrique non suivie → ignore_rubrique", () => {
    expect(statutDestinataire(ab({ rubriques: ["sport"] }), emission(), maintenant)).toBe(
      "ignore_rubrique",
    );
  });
  it("abonnement « Urgent » sur article urgent → envoye même sans la rubrique", () => {
    expect(
      statutDestinataire(
        ab({ rubriques: ["sport"], urgent: true }),
        emission({ urgent: true, rubrique: "sante" }),
        maintenant,
      ),
    ).toBe("envoye");
  });
  it("fréquence : déjà envoyé il y a <1 h → ignore_frequent", () => {
    expect(
      statutDestinataire(
        ab({ dernier_envoi_le: new Date(maintenant.getTime() - 10 * 60_000) }),
        emission(),
        maintenant,
      ),
    ).toBe("ignore_frequent");
  });
  it("fréquence : envoyé il y a >1 h → envoye", () => {
    expect(
      statutDestinataire(
        ab({ dernier_envoi_le: new Date(maintenant.getTime() - FREQUENCE_MS - 1000) }),
        emission(),
        maintenant,
      ),
    ).toBe("envoye");
  });
  it("URGENT bypass la fréquence", () => {
    expect(
      statutDestinataire(
        ab({ dernier_envoi_le: new Date(maintenant.getTime() - 60_000) }),
        emission({ urgent: true }),
        maintenant,
      ),
    ).toBe("envoye");
  });
});

describe("selectionnerDestinataires + message", () => {
  it("décide pour chaque abonnement, dans l'ordre", () => {
    const liste = [ab({ id: "a1" }), ab({ id: "a2", rubriques: ["sport"] }), ab({ id: "a3", urgent: true })];
    const r = selectionnerDestinataires(liste, emission({ urgent: true }));
    expect(r.map((x) => x.statut)).toEqual(["envoye", "ignore_rubrique", "envoye"]);
    expect(r.map((x) => x.abonnement.id)).toEqual(["a1", "a2", "a3"]);
  });

  it("le message porte le message_id anti-doublon et le lien", () => {
    const m = construireMessage(emission({ message_id: "uuid-1", chapo_140: "Le chapô" }));
    expect(m.titre).toBe("Titre");
    expect(m.corps).toBe("Le chapô");
    expect(m.data.message_id).toBe("uuid-1");
    expect(m.data.url).toContain("/article/");
  });
});
