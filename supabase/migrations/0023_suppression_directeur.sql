-- =====================================================================
-- 0023 — SUPPRESSION PAR LE DIRECTEUR GÉNÉRAL, QUEL QUE SOIT LE STATUT
--   Décision du fondateur (16/12/2026) : l'administrateur (directeur
--   général) doit pouvoir supprimer définitivement n'importe quel article,
--   y compris publié ou retiré. Remplace la règle de 0012-A.
--
--   Ce qui reste garanti :
--     · seul le directeur général supprime (RPC + politique RLS existante) ;
--     · chaque suppression est inscrite dans audit_logs AVANT l'effacement
--       (titre, slug, statut, date de publication, nombre de révisions) ;
--     · tout autre chemin (DELETE brut, service_role, superuser) reste
--       refusé pour un article publié/retiré : le trigger n'ouvre la porte
--       qu'à l'appel de supprimer_article() par le directeur général ;
--     · les notifications encore en file pour cet article sont annulées.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.supprimer_article(p_article uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: suppression réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;

  -- Trace conservée même après l'effacement de l'article
  PERFORM public.journaliser('suppression_definitive', 'article', p_article::text,
    jsonb_build_object(
      'slug', a.slug,
      'titre', a.titre,
      'statut', a.statut,
      'publie_le', a.publie_le,
      'revisions', (SELECT count(*) FROM public.article_revisions WHERE article_id = p_article)));

  -- Aucune notification ne part pour un article supprimé
  UPDATE public.push_envois
     SET statut = 'annule'
   WHERE article_id = p_article AND statut IN ('en_attente', 'en_cours');

  -- Drapeaux locaux à la transaction : seul cet appel peut toucher aux
  -- révisions immuables et franchir le verrou de suppression des publiés.
  PERFORM set_config('app.archive_acceptee', '1', true);
  DELETE FROM public.article_revisions WHERE article_id = p_article;
  PERFORM set_config('app.archive_acceptee', '', true);

  PERFORM set_config('app.suppression_directeur', '1', true);
  DELETE FROM public.articles WHERE id = p_article;
  PERFORM set_config('app.suppression_directeur', '', true);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.supprimer_article(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.supprimer_article(uuid) TO authenticated;

-- Verrou (trigger) : un article publié ou retiré ne quitte la base QUE par
-- supprimer_article() appelée par le directeur général (drapeau + rôle vérifiés).
CREATE OR REPLACE FUNCTION public.bloquer_suppression_article()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.publie_le IS NOT NULL OR OLD.statut IN ('publie', 'retire'))
     AND NOT (coalesce(current_setting('app.suppression_directeur', true), '') = '1'
              AND public.est_directeur()) THEN
    RAISE EXCEPTION 'CONFLIT: article déjà publié — suppression définitive interdite hors espace rédaction (directeur général)'
      USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$$;
