-- =====================================================================
-- 0010 — Push : abonnement/désabonnement « un clic » (l'endpoint est
--        la capacité), journal des clics, hygiène (>60 j), accès
--        PUBLIC sur les fonctions relais (la RLS ne convient pas aux
--        abonnements anonymes : l'endpoint fait foi).
-- =====================================================================

-- Enregistrement / mise à jour d'un abonnement (upsert)
CREATE OR REPLACE FUNCTION public.enregistrer_abonnement(
  p_endpoint  text,
  p_p256dh    text,
  p_auth      text,
  p_rubriques text[] DEFAULT '{}',
  p_urgent    boolean DEFAULT false,
  p_appareil  text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_endpoint IS NULL OR length(p_endpoint) < 30 THEN
    RAISE EXCEPTION 'VALIDATION: endpoint push invalide' USING ERRCODE = '22023';
  END IF;
  IF p_p256dh IS NULL OR length(p_p256dh) < 10 OR p_auth IS NULL OR length(p_auth) < 10 THEN
    RAISE EXCEPTION 'VALIDATION: clés push invalides' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.push_subscriptions
    (endpoint, p256dh, auth, rubriques, urgent, appareil, user_id, dernier_acces_le, actif)
  VALUES
    (p_endpoint, p_p256dh, p_auth, coalesce(p_rubriques, '{}'), coalesce(p_urgent, false),
     p_appareil, auth.uid(), now(), true)
  ON CONFLICT (endpoint) DO UPDATE SET
    p256dh          = EXCLUDED.p256dh,
    auth            = EXCLUDED.auth,
    rubriques       = EXCLUDED.rubriques,
    urgent          = EXCLUDED.urgent,
    appareil        = EXCLUDED.appareil,
    actif           = true,
    user_id         = COALESCE(auth.uid(), public.push_subscriptions.user_id),
    dernier_acces_le = now();
END;
$$;
-- Appelable par un visiteur (anon) comme par un connecté : l'upsert
-- relie l'abonnement au compte seulement si auth.uid() est présent.
REVOKE EXECUTE ON FUNCTION public.enregistrer_abonnement(text, text, text, text[], boolean, text)
  FROM PUBLIC;
GRANT  EXECUTE ON FUNCTION public.enregistrer_abonnement(text, text, text, text[], boolean, text)
  TO anon, authenticated;

-- Désabonnement en un clic : seul celui qui détient l'endpoint
-- (abonnement anonyme) ou le propriétaire connecté peut supprimer.
CREATE OR REPLACE FUNCTION public.desabonner_push(p_endpoint text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ok boolean;
BEGIN
  DELETE FROM public.push_subscriptions
   WHERE endpoint = p_endpoint
     AND (user_id IS NULL OR user_id = auth.uid());
  v_ok := FOUND;
  RETURN v_ok;
END;
$$;
GRANT EXECUTE ON FUNCTION public.desabonner_push(text) TO PUBLIC;

-- Clic : journalise puis renvoie l'article à ouvrir (redirection)
CREATE OR REPLACE FUNCTION public.journaliser_clic(p_envoi uuid, p_sub uuid DEFAULT NULL)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_lien text;
BEGIN
  SELECT lien INTO v_lien FROM public.push_envois WHERE id = p_envoi;
  IF v_lien IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: envoi push introuvable' USING ERRCODE = '22023';
  END IF;
  UPDATE public.push_envois SET clics = clics + 1 WHERE id = p_envoi;
  IF p_sub IS NOT NULL THEN
    UPDATE public.push_envois_destinataires
       SET clic_le = now()
     WHERE envoi_id = p_envoi AND subscription_id = p_sub;
  END IF;
  RETURN v_lien;
END;
$$;
GRANT EXECUTE ON FUNCTION public.journaliser_clic(uuid, uuid) TO PUBLIC;

-- Hygiène (cron) : purge les abonnements inactifs depuis >60 jours.
-- Service role UNIQUEMENT (un purge global appelable par tous = DoS).
CREATE OR REPLACE FUNCTION public.purger_abonnements_push()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  WITH suppr AS (
    DELETE FROM public.push_subscriptions
     WHERE NOT actif
        OR coalesce(dernier_acces_le, cree_le) < now() - interval '60 days'
     RETURNING 1
  )
  SELECT count(*)::int INTO v_n FROM suppr;
  RETURN v_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.purger_abonnements_push() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.purger_abonnements_push() TO service_role;
