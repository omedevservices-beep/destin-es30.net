// =====================================================================
// push-notifier — Edge Function (Deno) : traite la file push.
// Même cerveau que le serveur Node (shared/logique-push.ts) :
// sélection, fréquence ≤1/h sauf Urgent, purge410/404, journal.
// RÉSERVATION PAR COUPLE (revue v2, point2) : chaque couple
// (envoi, abonné) est réservé et VALIDÉ (commit) par un appel dédié
// AVANT web-push — chaque appel supabase-js engage sa propre
// transaction, une panne ne peut donc plus effacer les couples déjà
// servis, et une réservation existante n'est jamais renvoyée.
// Déclencheur prod : appel applicatif après INSERT (aucun trigger
// PostgreSQL sur push_envois) — un seul déclencheur.
// Secret : header x-cron-secret (CRON_SECRET).
// =====================================================================
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3";
import {
  construireMessage,
  selectionnerDestinataires,
} from "../../shared/logique-push.ts";

Deno.serve(async (req) => {
  const secret = Deno.env.get("CRON_SECRET");
  const fourni = req.headers.get("x-cron-secret") ?? "";
  if (!secret || fourni !== secret) {
    return new Response(JSON.stringify({ erreur: "Secret de cron invalide" }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }

  const supabase = createClient(
    Deno.env.get("NEXT_PUBLIC_SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { auth: { persistSession: false } },
  );

  // Lease : remet en file les 'en_cours' abandonnés (>10 min).
  await supabase.rpc("remettre_en_file_envois");

  const { data: envois, error } = await supabase
    .from("push_envois")
    .select("id, message_id, rubrique, titre, chapo_140, lien, urgent")
    .eq("statut", "en_attente")
    .order("cree_le")
    .limit(50);
  if (error) return json({ erreur: error.message }, 500);

  const vapid = {
    subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:admin@destinees30.net",
    publicKey: Deno.env.get("NEXT_PUBLIC_VAPID_PUBLIC_KEY")!,
    privateKey: Deno.env.get("VAPID_PRIVATE_KEY")!,
  };

  let traites = 0;
  let destinaires = 0;
  let purges = 0;

  /** Valide (commit) le statut final du couple réservé. */
  const finaliser = async (envoiId: string, subId: string, statut: string, erreur?: string) => {
    await supabase
      .from("push_envois_destinataires")
      .update({ statut, erreur: erreur ?? null })
      .eq("envoi_id", envoiId)
      .eq("subscription_id", subId)
      .eq("statut", "reserve");
  };

  for (const envoi of envois ?? []) {
    // RÉCLAMATION ATOMIQUE : ne passe 'en_attente' → 'en_cours' que si
    // personne d'autre (dont /api/cron/push) ne l'a déjà pris.
    const { data: claimed } = await supabase
      .from("push_envois")
      .update({ statut: "en_cours", revendique_le: new Date().toISOString() })
      .eq("id", envoi.id)
      .eq("statut", "en_attente")
      .select("id");
    if (!claimed || claimed.length === 0) continue; // pris par un autre déclencheur
    traites += 1;
    const { data: abonnes } = await supabase
      .from("push_subscriptions")
      .select("id, endpoint, p256dh, auth, rubriques, urgent, dernier_envoi_le")
      .eq("actif", true);

    const emission = {
      rubrique: envoi.rubrique as string | null,
      urgent: envoi.urgent as boolean,
      titre: envoi.titre as string,
      chapo_140: envoi.chapo_140 as string,
      lien: envoi.lien as string,
      message_id: envoi.message_id as string,
    };
    const message = construireMessage(emission);
    let envoyes = 0;

    for (const { abonnement, statut } of selectionnerDestinataires(
      (abonnes ?? []) as never,
      emission,
    )) {
      if (statut !== "envoye") {
        // Décision d'exclusion : journal final engagé directement.
        await supabase.from("push_envois_destinataires").upsert(
          { envoi_id: envoi.id, subscription_id: abonnement.id, statut },
          { onConflict: "envoi_id,subscription_id", ignoreDuplicates: true },
        );
        continue;
      }

      // RÉSERVATION ENGAGÉE AVANT L'ENVOI (revue v2, point2) : le
      // couple (envoi, abonné) est commité, puis web-push part. Une
      // réservation existante n'est JAMAIS renvoyée automatiquement.
      const { data: reserve } = await supabase
        .from("push_envois_destinataires")
        .upsert(
          { envoi_id: envoi.id, subscription_id: abonnement.id, statut: "reserve" },
          { onConflict: "envoi_id,subscription_id", ignoreDuplicates: true },
        )
        .select("subscription_id");
      if (!reserve || reserve.length === 0) continue; // déjà réservé/servi

      // Fréquence ATOMIQUE : place horaire réclamée en base avant envoi.
      if (!emission.urgent) {
        const uneHeureAvant = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { data: slot } = await supabase
          .from("push_subscriptions")
          .update({ dernier_envoi_le: new Date().toISOString() })
          .eq("id", abonnement.id)
          .or(`dernier_envoi_le.is.null,dernier_envoi_le.lte.${uneHeureAvant}`)
          .select("id");
        if (!slot || slot.length === 0) {
          await finaliser(envoi.id, abonnement.id, "ignore_frequent");
          continue;
        }
      }

      try {
        await webpush.sendNotification(
          {
            endpoint: abonnement.endpoint,
            keys: { p256dh: abonnement.p256dh, auth: abonnement.auth },
          },
          JSON.stringify({ title: message.titre, body: message.corps, data: message.data }),
          { vapidDetails: vapid },
        );
        envoyes += 1;
        destinaires += 1;
        await finaliser(envoi.id, abonnement.id, "envoye");
        await supabase
          .from("push_subscriptions")
          .update({ dernier_envoi_le: new Date().toISOString() })
          .eq("id", abonnement.id);
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        const purge = code === 404 || code === 410;
        if (purge) purges += 1;
        await finaliser(
          envoi.id,
          abonnement.id,
          purge ? "expire" : "echec",
          String((e as Error).message ?? e).slice(0, 500),
        );
        if (purge) {
          await supabase.from("push_subscriptions").update({ actif: false }).eq("id", abonnement.id);
        }
      }
    }

    await supabase
      .from("push_envois")
      .update({ statut: "envoye", envoye_le: new Date().toISOString(), destinataires: envoyes })
      .eq("id", envoi.id)
      .eq("statut", "en_cours"); // on ne clot que l'envoi qu'on a réclamé
  }

  return json({ traites, destinaires, purges });
});

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}
