-- =====================================================================
-- 0022 — CORRECTIF DE SÉCURITÉ : les tests de rôle ne renvoient JAMAIS NULL
--
--   Avant : mon_role() renvoie NULL pour un compte sans profil actif
--   (profil désactivé, compte supprimé dont le jeton n'a pas expiré, jeton
--   d'un lecteur sans ligne profiles). est_directeur() & co renvoyaient
--   alors NULL, et dans les 13 fonctions métier écrites
--       IF NOT public.est_xxx() THEN RAISE ...
--   « NOT NULL » vaut NULL : la condition n'était pas vraie, l'exception
--   n'était PAS levée, et l'appel passait (constaté sur la base réelle le
--   16/12/2026 : supprimer_article() accepté pour un identifiant inconnu).
--
--   Après : COALESCE(..., false) — un rôle inconnu vaut « non ». Les
--   politiques RLS (qui traitaient déjà NULL comme faux) ne changent pas.
-- =====================================================================

CREATE OR REPLACE FUNCTION public.est_redaction()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.mon_role() IN ('directeur_general','redacteur_en_chef','journaliste'), false);
$$;

CREATE OR REPLACE FUNCTION public.est_moderateur()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.mon_role() IN ('directeur_general','redacteur_en_chef','journaliste','moderateur'), false);
$$;

CREATE OR REPLACE FUNCTION public.est_direction()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.mon_role() IN ('directeur_general','redacteur_en_chef'), false);
$$;

CREATE OR REPLACE FUNCTION public.est_directeur()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT COALESCE(public.mon_role() = 'directeur_general', false);
$$;
