-- =====================================================================
-- 0007 — L'envoi en relecture archive une révision (snapshot du contenu
--        à chaque étape de validation, cahier §3.5 « révisions »).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.soumettre_en_relecture(p_article uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF NOT ((a.auteur_id = auth.uid() AND public.est_redaction()) OR public.est_direction()) THEN
    RAISE EXCEPTION 'DROIT: seul l''auteur peut soumettre son brouillon' USING ERRCODE = '42501';
  END IF;
  IF a.statut <> 'brouillon' THEN
    RAISE EXCEPTION 'CONFLIT: seul un brouillon peut être soumis en relecture' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles SET statut = 'en_relecture' WHERE id = p_article;
  PERFORM public.archiver_revision(p_article, auth.uid(), 'soumission en relecture');
  PERFORM public.journaliser('soumission_relecture', 'article', p_article::text,
                             jsonb_build_object('slug', a.slug));
END;
$$;
