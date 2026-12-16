-- =====================================================================
-- REVUE v2 — point2 : réservation/commit PAR COUPLE avant l'envoi.
-- Le statut 'reserve' matérialise une réservation engagée (INSERT
-- committé AVANT web-push) : jamais renvoyée automatiquement, même
-- après un crash en cours de lot ou une reprise par lease.
-- =====================================================================

ALTER TABLE public.push_envois_destinataires
  DROP CONSTRAINT IF EXISTS push_envois_destinataires_statut_check;

ALTER TABLE public.push_envois_destinataires
  ADD CONSTRAINT push_envois_destinataires_statut_check
  CHECK (statut IN ('reserve', 'envoye', 'ignore_frequent', 'ignore_rubrique', 'expire', 'echec'));
