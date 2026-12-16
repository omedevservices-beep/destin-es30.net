-- =====================================================================
-- REVUE v2 — point8 : droits d'EXÉCUTION des fonctions SECURITY DEFINER.
--   · remettre_en_file_envois() → service_role SEUL (0012 avait re-granté
--     authenticated : un lecteur connecté pouvait relancer la file).
--   · fin de l'exécution PUBLIC sur les fonctions à visée publique :
--     droits explicites anon + authenticated + service_role (droits
--     effectifs conservés pour ces rôles).
--   · publier_programmes() → service_role seul (publication programmée
--     réservée au cron serveur ; anon/authenticated perdent l'accès).
-- =====================================================================

REVOKE EXECUTE ON FUNCTION public.remettre_en_file_envois()
  FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.remettre_en_file_envois() TO service_role;

DO $$
DECLARE f text;
BEGIN
  -- Fonctions appelées par le site public (ou les politiques RLS) :
  -- PUBLIC disparaît, droits explicites conservent le comportement
  -- anon/authenticated à l'identique.
  FOREACH f IN ARRAY ARRAY[
    'confirmer_newsletter(text)',
    'desabonner_newsletter(text)',
    'desabonner_push(text)',
    'incrementer_vue(text,text)',
    'journaliser_clic(uuid,uuid)',
    'rechercher_articles(text,integer,timestamp with time zone,uuid)',
    'consommer_quota(text,text,integer,integer)',
    'est_directeur()',
    'est_direction()',
    'est_moderateur()',
    'est_redaction()',
    'mon_role()',
    'statut_commentaire_a_insertion()'
  ] LOOP
    EXECUTE format('REVOKE EXECUTE ON FUNCTION public.%s FROM PUBLIC', f);
    EXECUTE format('GRANT  EXECUTE ON FUNCTION public.%s TO anon, authenticated, service_role', f);
  END LOOP;

  -- Publication programmée : aucun appel applicatif anon/authenticated.
  EXECUTE 'REVOKE EXECUTE ON FUNCTION public.publier_programmes() FROM PUBLIC, anon, authenticated';
  EXECUTE 'GRANT  EXECUTE ON FUNCTION public.publier_programmes() TO service_role';
END
$$;
