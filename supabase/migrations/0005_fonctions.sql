-- =====================================================================
-- DESTINÉES30.NET — migration0005 : fonctions métier (RPC)
-- Toutes les TRANSITIONS d'état passent par ces RPC SECURITY DEFINER :
-- elles vérifient le rôle, écrivent l'audit (art.5) et sont les seules
-- autorisées à franchir les états du workflow éditorial (F-23).
-- Codes d'erreur : DROIT: (403) · VALIDATION: (400) · CONFLIT: (409)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Interne : snapshot + archivage en révision (articles4 et5)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.archiver_revision(
  p_article uuid,
  p_auteur  uuid DEFAULT NULL,
  p_motif   text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_version int;
BEGIN
  SELECT coalesce(max(version), 0) + 1 INTO v_version
  FROM public.article_revisions WHERE article_id = p_article;

  INSERT INTO public.article_revisions (article_id, version, snapshot, auteur_id, motif)
  SELECT p_article, v_version,
         jsonb_build_object(
           'titre', titre, 'chapo', chapo, 'contenu', contenu,
           'rubrique_id', rubrique_id, 'type', type, 'statut', statut,
           'meta_description', meta_description,
           'image_url', image_url, 'legende', legende, 'credit', credit
         ),
         COALESCE(p_auteur, auth.uid()), p_motif
  FROM public.articles WHERE id = p_article;
END;
$$;

-- ---------------------------------------------------------------------
-- Interne : file d'attente push (anti-doublon :1 envoi par article)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.filer_push(p_article uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.articles%ROWTYPE;
  v_site text;
BEGIN
  SELECT * INTO a FROM public.articles WHERE id = p_article;
  IF a.id IS NULL OR a.statut <> 'publie' THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.push_envois WHERE article_id = p_article) THEN RETURN; END IF;

  v_site := coalesce(NULLIF(current_setting('app.site_url', true), ''),
                     'http://localhost:3000');

  INSERT INTO public.push_envois (article_id, rubrique, titre, chapo_140, image_url, lien, urgent, statut)
  SELECT a.id, r.slug, a.titre, left(a.chapo, 140), a.image_url,
         v_site || '/article/' || a.slug, a.urgent, 'en_attente'
  FROM public.rubriques r WHERE r.id = a.rubrique_id;
END;
$$;

-- =====================================================================
-- WORKFLOW ARTICLES (F-23 · F-26 · F-28 · F-29)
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
  PERFORM public.journaliser('soumission_relecture', 'article', p_article::text,
                             jsonb_build_object('slug', a.slug));
END;
$$;

CREATE OR REPLACE FUNCTION public.renvoyer_en_brouillon(p_article uuid, p_motif text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF NOT ((a.auteur_id = auth.uid() AND public.est_redaction()) OR public.est_direction()) THEN
    RAISE EXCEPTION 'DROIT: action non autorisée' USING ERRCODE = '42501';
  END IF;
  IF a.statut <> 'en_relecture' THEN
    RAISE EXCEPTION 'CONFLIT: seul un article en relecture peut être renvoyé' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles SET statut = 'brouillon' WHERE id = p_article;
  PERFORM public.journaliser('renvoi_brouillon', 'article', p_article::text,
                             jsonb_build_object('motif', p_motif));
END;
$$;

CREATE OR REPLACE FUNCTION public.programmer_article(p_article uuid, p_quand timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: programmation réservée à la direction' USING ERRCODE = '42501';
  END IF;
  IF p_quand IS NULL OR p_quand <= now() THEN
    RAISE EXCEPTION 'VALIDATION: la date de publication doit être future' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF a.statut NOT IN ('brouillon','en_relecture') THEN
    RAISE EXCEPTION 'CONFLIT: cet article ne peut pas être programmé' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles
  SET statut = 'publie', publie_le = p_quand, validateur_id = auth.uid()
  WHERE id = p_article;

  PERFORM public.archiver_revision(p_article, auth.uid(), 'programmation');
  PERFORM public.journaliser('programmation', 'article', p_article::text,
                             jsonb_build_object('publie_le', p_quand));
END;
$$;

CREATE OR REPLACE FUNCTION public.publier_article(p_article uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: publication réservée à la direction (DG / rédacteur en chef)' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF a.statut <> 'en_relecture' THEN
    RAISE EXCEPTION 'CONFLIT: seul un article en relecture peut être publié' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles
  SET statut = 'publie', publie_le = coalesce(a.publie_le, now()), validateur_id = auth.uid()
  WHERE id = p_article;

  PERFORM public.archiver_revision(p_article, auth.uid(), 'publication');
  PERFORM public.filer_push(p_article);              -- immédiat → file d'attente
  PERFORM public.journaliser('publication', 'article', p_article::text,
                             jsonb_build_object('slug', a.slug, 'titre', a.titre));
END;
$$;

CREATE OR REPLACE FUNCTION public.rectifier_article(
  p_article uuid,
  p_motif   text,
  p_titre   text DEFAULT NULL,
  p_chapo   text DEFAULT NULL,
  p_contenu jsonb DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: rectification réservée à la direction' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motif, ''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif de rectification obligatoire' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF a.statut <> 'publie' THEN
    RAISE EXCEPTION 'CONFLIT: seuls les articles publiés peuvent être rectifiés' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles
  SET titre = coalesce(p_titre, titre),
      chapo = coalesce(p_chapo, chapo),
      contenu = coalesce(p_contenu, contenu),
      rectifie_le = now()
  WHERE id = p_article;

  PERFORM public.archiver_revision(p_article, auth.uid(), 'rectification: ' || p_motif);
  PERFORM public.journaliser('rectification', 'article', p_article::text,
                             jsonb_build_object('motif', p_motif));
END;
$$;

CREATE OR REPLACE FUNCTION public.retirer_article(p_article uuid, p_motif text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.articles%ROWTYPE;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: retrait réservé à la direction' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motif, ''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif de retrait obligatoire' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO a FROM public.articles WHERE id = p_article FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023'; END IF;
  IF a.statut <> 'publie' THEN
    RAISE EXCEPTION 'CONFLIT: seuls les articles publiés peuvent être retirés' USING ERRCODE = '55000';
  END IF;

  UPDATE public.articles
  SET statut = 'retire', retire_le = now(), motif_retrait = trim(p_motif)
  WHERE id = p_article;

  -- push en attente annulé
  UPDATE public.push_envois SET statut = 'annule'
  WHERE article_id = p_article AND statut = 'en_attente';

  PERFORM public.archiver_revision(p_article, auth.uid(), 'retrait: ' || p_motif);
  PERFORM public.journaliser('retrait', 'article', p_article::text,
                             jsonb_build_object('motif', p_motif, 'slug', a.slug));
END;
$$;

-- Publication programmée : appelée par /api/cron/publier (cron externe).
-- Seuls les articles dus SANS envoi push sont traités (anti-doublon).
CREATE OR REPLACE FUNCTION public.publier_programmes()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  a public.articles%ROWTYPE;
  v_n int := 0;
BEGIN
  FOR a IN
    SELECT * FROM public.articles ar
    WHERE ar.statut = 'publie' AND ar.publie_le <= now()
      AND NOT EXISTS (SELECT 1 FROM public.push_envois pe WHERE pe.article_id = ar.id)
    ORDER BY ar.publie_le
  LOOP
    PERFORM public.filer_push(a.id);
    PERFORM public.journaliser('publication', 'article', a.id::text,
                               jsonb_build_object('slug', a.slug, 'programmee', true));
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;

-- Suppression définitive (DG) : l'histoire part dans l'audit immuable.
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
    RAISE EXCEPTION 'CONFLIT: retirez d''abord l''article publié' USING ERRCODE = '55000';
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

-- =====================================================================
-- COMMENTAIRES (module5) — dépôt, signalement, modération, bannissement
-- =====================================================================

CREATE OR REPLACE FUNCTION public.deposer_commentaire(
  p_article   uuid,
  p_contenu   text,
  p_parent    uuid DEFAULT NULL,
  p_ip        text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ok  boolean;
  v_id  uuid;
  v_hash text := coalesce(p_ip, NULLIF(current_setting('app.ip_hash', true), ''));
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'DROIT: connexion requise pour commenter' USING ERRCODE = '42501';
  END IF;
  SELECT NOT banni AND actif INTO v_ok FROM public.profiles WHERE id = v_uid;
  IF v_ok IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'DROIT: compte inactif ou banni' USING ERRCODE = '42501';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.articles
    WHERE id = p_article AND statut = 'publie' AND publie_le <= now()
  ) THEN
    RAISE EXCEPTION 'VALIDATION: article indisponible' USING ERRCODE = '22023';
  END IF;

  IF p_parent IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.commentaires
    WHERE id = p_parent AND article_id = p_article AND statut = 'approuve'
  ) THEN
    RAISE EXCEPTION 'VALIDATION: commentaire parent invalide' USING ERRCODE = '22023';
  END IF;

  -- Fréquence :10 commentaires /10 minutes par empreinte
  IF NOT public.consommer_quota('commentaire', coalesce(v_hash, 'anonyme'), 10, 10) THEN
    RAISE EXCEPTION 'FREQUENCE: trop de commentaires — réessayez dans quelques minutes' USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.commentaires (article_id, auteur_id, parent_id, contenu, empreinte_ip)
  VALUES (p_article, v_uid, p_parent, trim(p_contenu), v_hash)
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.signaler_commentaire(p_commentaire uuid, p_ip text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_uid uuid := auth.uid(); v_n int; v_ok boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'DROIT: connexion requise pour signaler' USING ERRCODE = '42501';
  END IF;
  SELECT NOT banni AND actif INTO v_ok FROM public.profiles WHERE id = v_uid;
  IF v_ok IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'DROIT: compte inactif ou banni' USING ERRCODE = '42501';
  END IF;

  UPDATE public.commentaires SET signalements = signalements + 1
  WHERE id = p_commentaire AND statut = 'approuve'
  RETURNING signalements INTO v_n;

  IF v_n IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: commentaire introuvable ou non approuvé' USING ERRCODE = '22023';
  END IF;

  IF v_n >= 3 THEN
    UPDATE public.commentaires SET statut = 'signale'
    WHERE id = p_commentaire AND statut = 'approuve';
    PERFORM public.journaliser('signalement_auto', 'commentaire', p_commentaire::text,
                               jsonb_build_object('signalements', v_n), v_uid, p_ip);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.moderer_commentaire(
  p_commentaire uuid,
  p_action      text,          -- approuver | refuser | masquer
  p_motif       text DEFAULT NULL
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_c public.commentaires%ROWTYPE; v_statut text;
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

  SELECT * INTO v_c FROM public.commentaires WHERE id = p_commentaire FOR UPDATE;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;

  v_statut := CASE p_action WHEN 'approuver' THEN 'approuve'
                            WHEN 'refuser' THEN 'refuse'
                            ELSE 'masque' END;

  UPDATE public.commentaires
  SET statut = v_statut, motif = CASE WHEN p_action = 'approuver' THEN NULL ELSE trim(p_motif) END
  WHERE id = p_commentaire;

  PERFORM public.journaliser('moderation_commentaire', 'commentaire', p_commentaire::text,
    jsonb_build_object('action', p_action, 'motif', p_motif, 'article_id', v_c.article_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.bannir_auteur(p_commentaire uuid, p_motif text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_auteur uuid;
BEGIN
  IF NOT public.est_moderateur() THEN
    RAISE EXCEPTION 'DROIT: modération réservée à la rédaction' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motif,''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif de bannissement obligatoire' USING ERRCODE = '22023';
  END IF;

  SELECT auteur_id INTO v_auteur FROM public.commentaires WHERE id = p_commentaire;
  IF v_auteur IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;

  UPDATE public.profiles SET banni = true WHERE id = v_auteur;
  PERFORM public.journaliser('bannissement', 'profile', v_auteur::text,
                             jsonb_build_object('motif', p_motif, 'commentaire', p_commentaire::text));
END;
$$;

CREATE OR REPLACE FUNCTION public.debannir_utilisateur(p_utilisateur uuid, p_motif text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: levée de bannissement réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET banni = false WHERE id = p_utilisateur;
  PERFORM public.journaliser('levee_bannissement', 'profile', p_utilisateur::text,
                             jsonb_build_object('motif', p_motif));
END;
$$;

-- =====================================================================
-- RECHERCHE PLEIN TEXTE (F-05) — pagination clé-valeur stable
-- (aucun doublon ni article manquant entre les pages)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.rechercher_articles(
  p_q        text,
  p_limite   int DEFAULT 20,
  p_avant_le timestamptz DEFAULT NULL,
  p_avant_id uuid DEFAULT NULL
) RETURNS SETOF public.articles LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY
  SELECT a.* FROM public.articles a
  WHERE a.statut = 'publie'
    AND a.publie_le <= now()
    AND (nullif(trim(p_q), '') IS NULL OR a.recherche @@ plainto_tsquery('french', p_q))
    AND (p_avant_le IS NULL OR (a.publie_le, a.id) < (p_avant_le, p_avant_id))
  ORDER BY a.publie_le DESC, a.id DESC
  LIMIT least(coalesce(p_limite, 20), 30);
END;
$$;

-- =====================================================================
-- STATISTIQUES (F-43) — tableau de bord DG / direction
-- =====================================================================
CREATE OR REPLACE FUNCTION public.stats_tableau_bord()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: statistiques réservées à la direction' USING ERRCODE = '42501';
  END IF;

  RETURN jsonb_build_object(
    'articles_publies',  (SELECT count(*) FROM public.articles WHERE statut = 'publie'),
    'brouillons',        (SELECT count(*) FROM public.articles WHERE statut = 'brouillon'),
    'en_relecture',      (SELECT count(*) FROM public.articles WHERE statut = 'en_relecture'),
    'retires',           (SELECT count(*) FROM public.articles WHERE statut = 'retire'),
    'vues_totales',      (SELECT coalesce(sum(vues), 0) FROM public.articles WHERE statut = 'publie'),
    'commentaires_en_attente', (SELECT count(*) FROM public.commentaires WHERE statut = 'en_attente'),
    'abonnes_push',      (SELECT count(*) FROM public.push_subscriptions WHERE actif),
    'envois_push',       (SELECT jsonb_build_object(
                            'envois', count(*),
                            'clics', coalesce(sum(clics), 0))
                          FROM public.push_envois WHERE statut = 'envoye'),
    'demandes_droit_reponse', (SELECT count(*) FROM public.demandes_droit_reponse
                               WHERE statut IN ('recue','en_cours')),
    'newsletter_abonnes', (SELECT count(*) FROM public.newsletter_abonnes WHERE statut = 'confirme'),
    'top_rubriques',     (SELECT coalesce(jsonb_agg(x), '[]'::jsonb) FROM (
                            SELECT r.nom AS nom, count(*) AS nb
                            FROM public.articles a
                            JOIN public.rubriques r ON r.id = a.rubrique_id
                            WHERE a.statut = 'publie'
                            GROUP BY r.nom ORDER BY nb DESC LIMIT 8
                          ) x)
  );
END;
$$;

-- =====================================================================
-- NEWSLETTER — double opt-in (optionnelle V1)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.confirmer_newsletter(p_token text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_email text;
BEGIN
  UPDATE public.newsletter_abonnes
  SET statut = 'confirme', confirme_le = now()
  WHERE token = p_token AND statut = 'en_attente'
  RETURNING email INTO v_email;

  IF v_email IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: lien de confirmation invalide ou expiré' USING ERRCODE = '22023';
  END IF;
  RETURN v_email;
END;
$$;

CREATE OR REPLACE FUNCTION public.desabonner_newsletter(p_token text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  UPDATE public.newsletter_abonnes
  SET statut = 'desabonne', desabonne_le = now()
  WHERE token = p_token AND statut IN ('en_attente','confirme');
END;
$$;

-- =====================================================================
-- Journalisation des connexions (spécification : audit des connexions)
-- =====================================================================
CREATE OR REPLACE FUNCTION public.noter_connexion()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM public.journaliser('connexion', NULL, NULL, NULL, auth.uid());
END;
$$;

-- =====================================================================
-- PRIVILÈGES D'EXÉCUTION (les RPC sensibles ne sont pas appelables
-- directement par le public ; l'audit est réservé à l'intérieur des RPC)
-- =====================================================================
REVOKE EXECUTE ON FUNCTION public.journaliser(text, text, text, jsonb, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.archiver_revision(uuid, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.filer_push(uuid) FROM PUBLIC, anon, authenticated;

REVOKE EXECUTE ON FUNCTION public.deposer_commentaire(uuid, text, uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.deposer_commentaire(uuid, text, uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.signaler_commentaire(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.signaler_commentaire(uuid, text) TO authenticated;

REVOKE EXECUTE ON FUNCTION public.soumettre_en_relecture(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.renvoyer_en_brouillon(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.programmer_article(uuid, timestamptz) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.publier_article(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.rectifier_article(uuid, text, text, text, jsonb) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.retirer_article(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.supprimer_article(uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.moderer_commentaire(uuid, text, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.bannir_auteur(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.debannir_utilisateur(uuid, text) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.stats_tableau_bord() FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION public.noter_connexion() FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.noter_connexion() TO authenticated;
-- (les GRANT vers authenticated pour les workflow sont rétablis ci-dessous)
GRANT EXECUTE ON FUNCTION public.soumettre_en_relecture(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.renvoyer_en_brouillon(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.programmer_article(uuid, timestamptz) TO authenticated;
GRANT EXECUTE ON FUNCTION public.publier_article(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.rectifier_article(uuid, text, text, text, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.retirer_article(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.supprimer_article(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.moderer_commentaire(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.bannir_auteur(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.debannir_utilisateur(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.stats_tableau_bord() TO authenticated;
-- Recherche + quota + newsletter : public (fonctions déjà sécurisées)
GRANT EXECUTE ON FUNCTION public.rechercher_articles(text, int, timestamptz, uuid) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.publier_programmes() TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.confirmer_newsletter(text) TO PUBLIC;
GRANT EXECUTE ON FUNCTION public.desabonner_newsletter(text) TO PUBLIC;
