-- =====================================================================
-- 0029 — Traçabilité complète de la modération des commentaires.
--
-- moderer_commentaire (approuver / refuser / masquer) inscrivait déjà
-- l'action et le motif au journal d'audit. Elle y ajoute désormais :
--   · statut_avant et statut_apres (on sait d'où vient chaque décision,
--     par exemple « signalé → masqué » ou « refusé → approuvé ») ;
--   · motif_precedent (le motif remplacé, s'il y en avait un) ;
--   · auteur (nom du compte ou pseudonyme du visiteur) et extrait du
--     texte, pour retrouver l'objet de la décision même si le
--     commentaire est supprimé plus tard.
-- Signature, droits et comportement inchangés : compatible avec le code
-- déjà en ligne. Le journal reste immuable (aucune écriture ailleurs).
-- =====================================================================

CREATE OR REPLACE FUNCTION public.moderer_commentaire(p_commentaire uuid, p_action text, p_motif text DEFAULT NULL::text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_c public.commentaires%ROWTYPE;
  v_statut text;
  v_auteur text;
BEGIN
  IF NOT public.est_moderateur() THEN
    RAISE EXCEPTION 'DROIT: modération réservée à la rédaction' USING ERRCODE = '42501';
  END IF;
  IF p_action NOT IN ('approuver','refuser','masquer') THEN
    RAISE EXCEPTION 'VALIDATION: action inconnue' USING ERRCODE = '22023';
  END IF;
  IF p_action IN ('refuser','masquer') AND length(trim(coalesce(p_motif,''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif obligatoire pour refuser ou masquer' USING ERRCODE = '22023';
  END IF;

  -- Verrou de ligne : deux modérateurs ne peuvent pas décider en même temps
  SELECT * INTO v_c FROM public.commentaires WHERE id = p_commentaire FOR UPDATE;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;

  v_statut := CASE p_action WHEN 'approuver' THEN 'approuve'
                            WHEN 'refuser' THEN 'refuse'
                            ELSE 'masque' END;

  UPDATE public.commentaires
  SET statut = v_statut, motif = CASE WHEN p_action = 'approuver' THEN NULL ELSE trim(p_motif) END
  WHERE id = p_commentaire;

  -- Nom affiché de l'auteur (compte ou pseudonyme du visiteur)
  SELECT coalesce(p.nom_complet, v_c.auteur_nom) INTO v_auteur
    FROM (SELECT 1) AS x LEFT JOIN public.profiles p ON p.id = v_c.auteur_id;

  PERFORM public.journaliser('moderation_commentaire', 'commentaire', p_commentaire::text,
    jsonb_build_object(
      'action', p_action,
      'motif', p_motif,
      'article_id', v_c.article_id,
      'statut_avant', v_c.statut,
      'statut_apres', v_statut,
      'motif_precedent', v_c.motif,
      'auteur', v_auteur,
      'extrait', left(v_c.contenu, 200)
    ));
END;
$function$;

-- Droits inchangés (rappel explicite : jamais exécutable par anon)
REVOKE ALL ON FUNCTION public.moderer_commentaire(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.moderer_commentaire(uuid, text, text) TO authenticated;

-- ---------------------------------------------------------------------
-- Alignement préproduction / production : sur Supabase, service_role
-- reçoit d'office l'exécution des nouvelles fonctions (privilèges par
-- défaut du projet). Une base locale (préproduction, tests) ne le fait
-- pas : on l'écrit explicitement. Sans effet en production (déjà vrai).
-- ---------------------------------------------------------------------
GRANT EXECUTE ON FUNCTION public.controler_texte_commentaire(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.deposer_commentaire_visiteur(uuid, text, text, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.modifier_commentaire(uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.supprimer_commentaire(uuid, text) TO service_role;
