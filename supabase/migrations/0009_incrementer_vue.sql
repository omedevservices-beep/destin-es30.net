-- =====================================================================
-- 0009 — Incrémentation de vues : fonction SECURITY DEFINER appelable
--        publiquement (le compteur n'est pas une donnée sensible), avec
--        quota intégré10 /10 min par IP (spec « statistiques de lecture »).
--        La table articles n'est PAS modifiable par anon (RLS) : seul
--        ce chemin contrôlé incrémente vues.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.incrementer_vue(p_slug text, p_empreinte text)
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_vues int;
BEGIN
  IF p_slug IS NULL OR length(trim(p_slug)) = 0 THEN
    RAISE EXCEPTION 'VALIDATION: slug absent' USING ERRCODE = '22023';
  END IF;
  IF NOT public.consommer_quota('vues', coalesce(p_empreinte, 'inconnu'), 10, 10) THEN
    RAISE EXCEPTION 'FREQUENCE: trop de requêtes, réessayez plus tard' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles
     SET vues = vues + 1
   WHERE slug = p_slug
     AND statut = 'publie'
     AND (publie_le IS NULL OR publie_le <= now())
   RETURNING vues INTO v_vues;

  IF v_vues IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023';
  END IF;
  RETURN v_vues;
END;
$$;

GRANT EXECUTE ON FUNCTION public.incrementer_vue(text, text) TO PUBLIC;
