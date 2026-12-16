-- =====================================================================
-- 0012 — VERROUX (correctifs de sécurité) :
--   A. Suppression : un article JAMAIS supprimé s'il a été publié
--      (même après retrait) — garde dans la RPC + trigger BEFORE DELETE
--      qui couvre aussi les chemins RLS bruts.
--   B. Push : état 'en_cours' + colonne de lease pour une RÉCLAMATION
--      ATOMIQUE des envois — l'Edge Function et /api/cron/push peuvent
--      courir ensemble sans double envoi (see shared/logique-push).
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. Suppression d'article : jamais un article déjà publié
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.supprimer_article(p_article uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: suppression réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF a.statut = 'publie' THEN
    -- Message conservé : test de régression existant (workflow.test).
    RAISE EXCEPTION 'CONFLIT: retirez d''abord l''article publié' USING ERRCODE = '55000';
  END IF;
  IF a.publie_le IS NOT NULL OR a.statut = 'retire' THEN
    -- Jamais de suppression après publication, même après retrait (art.5).
    RAISE EXCEPTION 'CONFLIT: article déjà publié — suppression définitive interdite' USING ERRCODE = '55000';
  END IF;

  PERFORM public.journaliser('suppression_definitive', 'article', p_article::text,
    jsonb_build_object('slug', a.slug, 'titre', a.titre,
                       'revisions', (SELECT count(*) FROM public.article_revisions WHERE article_id = p_article)));

  -- Flag local : seul cet appel peut toucher aux tables immuables
  PERFORM set_config('app.archive_acceptee', '1', true);
  DELETE FROM public.article_revisions WHERE article_id = p_article;
  PERFORM set_config('app.archive_acceptee', '', true);

  DELETE FROM public.articles WHERE id = p_article;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.supprimer_article(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.supprimer_article(uuid) TO authenticated;

-- Garde-ME (trigger) : couvre tout DELETE brut, quelle que soit la voie
-- (SQL direct, service_role, future route) — un article publié/retiré
-- ne quitte jamais la base.
CREATE OR REPLACE FUNCTION public.bloquer_suppression_article()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.publie_le IS NOT NULL OR OLD.statut IN ('publie', 'retire') THEN
    RAISE EXCEPTION 'CONFLIT: article déjà publié — suppression définitive interdite'
      USING ERRCODE = '55000';
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS articles_bloquer_suppression ON public.articles;
CREATE TRIGGER articles_bloquer_suppression
  BEFORE DELETE ON public.articles
  FOR EACH ROW EXECUTE FUNCTION public.bloquer_suppression_article();

-- ---------------------------------------------------------------------
-- B. Push : réclamation atomique des envois (anti double-envoi)
-- ---------------------------------------------------------------------
ALTER TABLE public.push_envois ADD COLUMN revendique_le timestamptz;

ALTER TABLE public.push_envois DROP CONSTRAINT push_envois_statut_check;
ALTER TABLE public.push_envois ADD CONSTRAINT push_envois_statut_check
  CHECK (statut IN ('en_attente', 'en_cours', 'envoye', 'echec', 'annule'));

-- Lease : un envoi 'en_cours' abandonné (crash) repasse en file après10 min.
-- Exécutée au début de chaque traitement (serveur + Edge Function).
CREATE OR REPLACE FUNCTION public.remettre_en_file_envois()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_n int;
BEGIN
  WITH r AS (
    UPDATE public.push_envois
       SET statut = 'en_attente', revendique_le = NULL
     WHERE statut = 'en_cours'
       AND coalesce(revendique_le, cree_le) < now() - interval '10 minutes'
    RETURNING 1
  )
  SELECT count(*)::int INTO v_n FROM r;
  RETURN v_n;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.remettre_en_file_envois() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.remettre_en_file_envois() TO service_role, authenticated;
