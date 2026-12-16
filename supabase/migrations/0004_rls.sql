-- =====================================================================
-- DESTINÉES30.NET — migration0004 : RLS sur TOUTES les tables
-- Matrice du cahier (§5 « Sécurité (RLS) ») + spec §Administration.
-- Rôles PG Supabase : anon · authenticated · service_role (BYPASSRLS).
-- Le harness de test crée ces rôles + le schéma auth avant l'exécution.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Helpers utilisés par les politiques (STABLE, SECURITY DEFINER)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mon_role()
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT p.role FROM public.profiles p WHERE p.id = auth.uid() AND p.actif;
$$;

CREATE OR REPLACE FUNCTION public.est_redaction()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.mon_role() IN ('directeur_general','redacteur_en_chef','journaliste');
$$;

CREATE OR REPLACE FUNCTION public.est_moderateur()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.mon_role() IN ('directeur_general','redacteur_en_chef','journaliste','moderateur');
$$;

CREATE OR REPLACE FUNCTION public.est_direction()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.mon_role() IN ('directeur_general','redacteur_en_chef');
$$;

CREATE OR REPLACE FUNCTION public.est_directeur()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.mon_role() = 'directeur_general';
$$;

-- Journalisation (art.5) — utilisée par les RPC métier ------------------
CREATE OR REPLACE FUNCTION public.journaliser(
  p_action      text,
  p_cible_type  text DEFAULT NULL,
  p_cible_id    text DEFAULT NULL,
  p_details     jsonb DEFAULT NULL,
  p_acteur      uuid DEFAULT NULL,
  p_ip          text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_acteur uuid := COALESCE(p_acteur, auth.uid());
BEGIN
  INSERT INTO public.audit_logs (acteur_id, acteur_role, action, cible_type, cible_id, details, empreinte_ip)
  VALUES (
    v_acteur,
    COALESCE((SELECT role FROM public.profiles WHERE id = v_acteur), 'systeme'),
    p_action, p_cible_type, p_cible_id, p_details,
    COALESCE(p_ip, NULLIF(current_setting('app.ip_hash', true), ''))
  );
END;
$$;

-- Limitation de fréquence (fenêtre glissante par tranche fixe) --------
CREATE OR REPLACE FUNCTION public.consommer_quota(
  p_route     text,
  p_empreinte text,
  p_max       int,
  p_minutes   int
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_fenetre timestamptz := to_timestamp(floor(extract(epoch from now()) / (p_minutes * 60)) * (p_minutes * 60));
  v_nb      int;
BEGIN
  INSERT INTO public.rate_limits (route, empreinte, fenetre, nb)
  VALUES (p_route, p_empreinte, v_fenetre, 1)
  ON CONFLICT (route, empreinte, fenetre)
  DO UPDATE SET nb = public.rate_limits.nb + 1
  RETURNING nb INTO v_nb;
  RETURN v_nb <= p_max;
END;
$$;

-- Horodatage modifie_le ------------------------------------------------
CREATE OR REPLACE FUNCTION public.bump_modifie_le()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.modifie_le := now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER articles_bump BEFORE UPDATE ON public.articles
  FOR EACH ROW EXECUTE FUNCTION public.bump_modifie_le();
CREATE TRIGGER rubriques_bump BEFORE UPDATE ON public.rubriques
  FOR EACH ROW EXECUTE FUNCTION public.bump_modifie_le();
CREATE TRIGGER commentaires_bump BEFORE UPDATE ON public.commentaires
  FOR EACH ROW EXECUTE FUNCTION public.bump_modifie_le();
CREATE TRIGGER profiles_bump BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.bump_modifie_le();
CREATE TRIGGER settings_bump BEFORE UPDATE ON public.settings
  FOR EACH ROW EXECUTE FUNCTION public.bump_modifie_le();

-- ---------------------------------------------------------------------
-- IMMUABILITÉ (art.5) : audit_logs et article_revisions ne peuvent être
-- ni modifiés ni supprimés. Contournement contrôlé UNIQUEMENT par
-- l'archive du DG (flag posé par la RPC supprimer_article, voir0005).
-- Les triggers valent aussi pour service_role (ils ne se contournent pas).
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bloquer_modification()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.archive_acceptee', true) = '1' THEN
    RETURN COALESCE(OLD, NEW);
  END IF;
  RAISE EXCEPTION 'TABLE_IMMUABLE: % est immuable (art.5 du cahier)', TG_TABLE_NAME
    USING ERRCODE = '23514';
END;
$$;

CREATE TRIGGER audit_logs_immuable BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.bloquer_modification();
CREATE TRIGGER revisions_immuable BEFORE UPDATE OR DELETE ON public.article_revisions
  FOR EACH ROW EXECUTE FUNCTION public.bloquer_modification();

-- ---------------------------------------------------------------------
-- Pré-modération : le statut final est DÉCIDÉ PAR LE SERVEUR
-- (rubrique.pre_moderation), jamais par le client.
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.statut_commentaire_a_insertion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_pre boolean;
BEGIN
  SELECT r.pre_moderation INTO v_pre
  FROM public.rubriques r
  JOIN public.articles a ON a.rubrique_id = r.id
  WHERE a.id = NEW.article_id;

  IF COALESCE(v_pre, false) THEN
    NEW.statut := 'en_attente';
  ELSE
    NEW.statut := 'approuve';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER commentaires_statut BEFORE INSERT ON public.commentaires
  FOR EACH ROW EXECUTE FUNCTION public.statut_commentaire_a_insertion();

-- =====================================================================
-- ACTIVATION RLS — les14 tables (+ liaisons et infrastructure)
-- =====================================================================
ALTER TABLE public.profiles                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rubriques               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sous_rubriques          ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.article_revisions       ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.mots_cles               ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.articles_mots_cles      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medias                  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commentaires            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_subscriptions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_envois             ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.push_envois_destinataires ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.demandes_droit_reponse  ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs              ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.newsletter_abonnes      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.settings                ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.rate_limits             ENABLE ROW LEVEL SECURITY;

-- =====================================================================
-- GRANTS (modèle Supabase : grants larges, la RLS restreint les lignes ;
-- les colonnes sensibles de profiles sont révoquées)
-- =====================================================================
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;

-- Profils : le public ne voit que les colonnes « noms publics »
REVOKE ALL ON public.profiles FROM anon, authenticated;
GRANT SELECT (id, nom_complet, role, actif, banni, cree_le, modifie_le)
  ON public.profiles TO anon, authenticated;

-- Tables jamais lues par le public
REVOKE ALL ON public.audit_logs FROM anon;
REVOKE ALL ON public.rate_limits FROM anon, authenticated;
REVOKE ALL ON public.push_envois FROM anon;
REVOKE ALL ON public.push_envois_destinataires FROM anon;
REVOKE ALL ON public.article_revisions FROM anon;

-- =====================================================================
-- POLITIQUES
-- =====================================================================

-- profiles : noms publics en lecture ; écriture = service_role/RPC only
CREATE POLICY profiles_select ON public.profiles
  FOR SELECT USING (true);

-- rubriques : public = actifs ; direction = tout ; écriture = direction
CREATE POLICY rubriques_select ON public.rubriques
  FOR SELECT USING (actif OR public.est_direction());
CREATE POLICY rubriques_insert ON public.rubriques
  FOR INSERT WITH CHECK (public.est_direction());
CREATE POLICY rubriques_update ON public.rubriques
  FOR UPDATE USING (public.est_direction()) WITH CHECK (public.est_direction());
CREATE POLICY rubriques_delete ON public.rubriques
  FOR DELETE USING (public.est_directeur());

-- sous_rubriques
CREATE POLICY sous_rubriques_select ON public.sous_rubriques
  FOR SELECT USING (
    EXISTS (SELECT 1 FROM public.rubriques r WHERE r.id = rubrique_id AND (r.actif OR public.est_direction()))
  );
CREATE POLICY sous_rubriques_insert ON public.sous_rubriques
  FOR INSERT WITH CHECK (public.est_direction());
CREATE POLICY sous_rubriques_update ON public.sous_rubriques
  FOR UPDATE USING (public.est_direction()) WITH CHECK (public.est_direction());
CREATE POLICY sous_rubriques_delete ON public.sous_rubriques
  FOR DELETE USING (public.est_directeur());

-- articles : le cœur de la matrice --------------------------------------
CREATE POLICY articles_select ON public.articles
  FOR SELECT USING (
    -- visiteur : uniquement publié et date passée
    (statut = 'publie' AND publie_le <= now())
    -- auteur : ses contenus en cours (jamais les brouillons des autres)
    OR (public.mon_role() IS NOT NULL AND auteur_id = auth.uid() AND statut IN ('brouillon','en_relecture'))
    -- direction : tout (rectifier / retirer)
    OR public.est_direction()
  );
CREATE POLICY articles_insert ON public.articles
  FOR INSERT WITH CHECK (
    public.est_redaction()
    AND statut = 'brouillon'                      -- toute création démarre en brouillon
    AND (auteur_id = auth.uid() OR public.est_direction())
  );
CREATE POLICY articles_update ON public.articles
  FOR UPDATE USING (
    (public.mon_role() IS NOT NULL AND auteur_id = auth.uid()
      AND statut = 'brouillon' AND public.est_redaction())
    OR public.est_direction()
  )
  WITH CHECK (
    (public.mon_role() IS NOT NULL AND auteur_id = auth.uid()
      AND statut = 'brouillon' AND public.est_redaction())
    OR public.est_direction()
  );
CREATE POLICY articles_delete ON public.articles
  FOR DELETE USING (public.est_directeur());  -- « retire et supprime » : direction

-- article_revisions : lecture direction ; écriture uniquement triggers/RPC
CREATE POLICY revisions_select ON public.article_revisions
  FOR SELECT USING (public.est_direction());

-- mots_cles
CREATE POLICY mots_cles_select ON public.mots_cles FOR SELECT USING (true);
CREATE POLICY mots_cles_insert ON public.mots_cles FOR INSERT WITH CHECK (public.est_redaction());
CREATE POLICY mots_cles_update ON public.mots_cles
  FOR UPDATE USING (public.est_direction()) WITH CHECK (public.est_direction());
CREATE POLICY mots_cles_delete ON public.mots_cles FOR DELETE USING (public.est_directeur());

-- liaison articles ↔ mots_cles
CREATE POLICY articles_mots_cles_select ON public.articles_mots_cles FOR SELECT USING (true);
CREATE POLICY articles_mots_cles_insert ON public.articles_mots_cles
  FOR INSERT WITH CHECK (public.est_redaction());
CREATE POLICY articles_mots_cles_delete ON public.articles_mots_cles
  FOR DELETE USING (public.est_redaction());

-- medias
CREATE POLICY medias_select ON public.medias FOR SELECT USING (true);
CREATE POLICY medias_insert ON public.medias
  FOR INSERT WITH CHECK (public.est_redaction() AND (auteur_id = auth.uid() OR public.est_direction()));
CREATE POLICY medias_update ON public.medias
  FOR UPDATE USING (auteur_id = auth.uid() OR public.est_direction())
  WITH CHECK (auteur_id = auth.uid() OR public.est_direction());
CREATE POLICY medias_delete ON public.medias FOR DELETE USING (public.est_directeur());

-- commentaires ---------------------------------------------------------
CREATE POLICY commentaires_select ON public.commentaires
  FOR SELECT USING (
    statut = 'approuve'                                          -- public
    OR (public.mon_role() IS NOT NULL AND auteur_id = auth.uid()) -- auteur
    OR public.est_moderateur()                                   -- file de modération
  );
CREATE POLICY commentaires_insert ON public.commentaires
  FOR INSERT WITH CHECK (
    public.mon_role() IS NOT NULL
    AND auteur_id = auth.uid()
    AND statut IN ('en_attente','approuve')   -- le trigger impose le statut final
    AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.banni)
  );
CREATE POLICY commentaires_update ON public.commentaires
  FOR UPDATE USING (public.est_moderateur()) WITH CHECK (public.est_moderateur());
CREATE POLICY commentaires_delete ON public.commentaires
  FOR DELETE USING (public.est_directeur());

-- push -----------------------------------------------------------------
CREATE POLICY push_sub_insert ON public.push_subscriptions
  FOR INSERT WITH CHECK (user_id IS NULL OR user_id = auth.uid());
CREATE POLICY push_sub_select ON public.push_subscriptions
  FOR SELECT USING (user_id = auth.uid() OR public.est_directeur());
CREATE POLICY push_sub_update ON public.push_subscriptions
  FOR UPDATE USING (user_id = auth.uid() OR public.est_directeur())
  WITH CHECK (user_id = auth.uid() OR public.est_directeur());
CREATE POLICY push_sub_delete ON public.push_subscriptions
  FOR DELETE USING (user_id = auth.uid() OR public.est_directeur());

CREATE POLICY push_envois_select ON public.push_envois
  FOR SELECT TO authenticated USING (public.est_direction());
CREATE POLICY push_destinataires_select ON public.push_envois_destinataires
  FOR SELECT TO authenticated USING (public.est_direction());

-- droit de réponse ------------------------------------------------------
CREATE POLICY droit_insert ON public.demandes_droit_reponse
  FOR INSERT WITH CHECK (statut = 'recue');
CREATE POLICY droit_select ON public.demandes_droit_reponse
  FOR SELECT USING (public.est_direction());
CREATE POLICY droit_update ON public.demandes_droit_reponse
  FOR UPDATE USING (public.est_direction()) WITH CHECK (public.est_direction());
CREATE POLICY droit_delete ON public.demandes_droit_reponse
  FOR DELETE USING (public.est_directeur());

-- audit : aucun accès anonyme ; lecture DG + rédacteur en chef uniquement
CREATE POLICY audit_select ON public.audit_logs
  FOR SELECT TO authenticated USING (public.est_direction());

-- newsletter : dépôt anonyme (en attente), lecture direction,
-- confirmation uniquement par RPC (définition)
CREATE POLICY newsletter_insert ON public.newsletter_abonnes
  FOR INSERT WITH CHECK (statut = 'en_attente');
CREATE POLICY newsletter_select ON public.newsletter_abonnes
  FOR SELECT USING (public.est_directeur());
CREATE POLICY newsletter_update ON public.newsletter_abonnes
  FOR UPDATE USING (public.est_directeur()) WITH CHECK (public.est_directeur());
CREATE POLICY newsletter_delete ON public.newsletter_abonnes
  FOR DELETE USING (public.est_directeur());

-- settings : lecture publique (réglages non secrets), écriture DG
CREATE POLICY settings_select ON public.settings FOR SELECT USING (true);
CREATE POLICY settings_insert ON public.settings
  FOR INSERT WITH CHECK (public.est_directeur());
CREATE POLICY settings_update ON public.settings
  FOR UPDATE USING (public.est_directeur()) WITH CHECK (public.est_directeur());
CREATE POLICY settings_delete ON public.settings FOR DELETE USING (false);

-- rate_limits : AUCUNE policy (service_role uniquement, par design)
