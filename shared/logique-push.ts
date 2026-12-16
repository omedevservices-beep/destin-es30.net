// =====================================================================
// Logique PUSH pure (sans I/O) — partagée entre le serveur Node
// (src/lib/server/push.ts) et l'Edge Function Deno
// (supabase/functions/push-notifier) : un seul cerveau, testé ici.
// =====================================================================

export type AbonnementPush = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  rubriques: string[];
  urgent: boolean;
  dernier_envoi_le: Date | string | null;
};

export type EmissionPush = {
  rubrique: string | null;
  urgent: boolean;
  titre: string;
  chapo_140: string;
  lien: string;
  message_id: string;
};

export type StatutDestinataire = "envoye" | "ignore_frequent" | "ignore_rubrique";

/** Fenêtre de fréquence : ≤1 envoi/heure par abonnement (sauf Urgent). */
export const FREQUENCE_MS = 60 * 60 * 1000;

/** Troncature du chapô à140 caractères (borné par la contrainte BDD). */
export function tronquerChapo(texte: string, max = 140): string {
  const t = (texte ?? "").trim();
  if (t.length <= max) return t;
  const coupe = t.slice(0, max - 1);
  const sansMotOrphelin = coupe.replace(/\s+\S*$/, "");
  return `${sansMotOrphelin || coupe}…`;
}

/**
 * Décision pour un abonnement donné :
 *   · concerne la rubrique de l'article (ou abonnement « Urgent » sur un
 *     article urgent) ;
 *   · fréquence :1 envoi/heure, sauf article urgent.
 */
export function statutDestinataire(
  ab: AbonnementPush,
  emission: EmissionPush,
  maintenant: Date = new Date(),
): StatutDestinataire {
  const parRubrique = emission.rubrique !== null && ab.rubriques.includes(emission.rubrique);
  const parUrgence = emission.urgent && ab.urgent;
  if (!parRubrique && !parUrgence) return "ignore_rubrique";

  if (
    !emission.urgent &&
    ab.dernier_envoi_le !== null &&
    new Date(ab.dernier_envoi_le).getTime() > maintenant.getTime() - FREQUENCE_MS
  ) {
    return "ignore_frequent";
  }
  return "envoye";
}

/** Sélection + décision pour tous les abonnements actifs. */
export function selectionnerDestinataires(
  abonnements: AbonnementPush[],
  emission: EmissionPush,
  maintenant: Date = new Date(),
): Array<{ abonnement: AbonnementPush; statut: StatutDestinataire }> {
  return abonnements.map((abonnement) => ({
    abonnement,
    statut: statutDestinataire(abonnement, emission, maintenant),
  }));
}

/** Message Web Push (titre, corps, données anti-doublon + lien). */
export function construireMessage(emission: EmissionPush): {
  titre: string;
  corps: string;
  data: { message_id: string; url: string };
} {
  return {
    titre: emission.titre,
    corps: emission.chapo_140,
    data: { message_id: emission.message_id, url: emission.lien },
  };
}
