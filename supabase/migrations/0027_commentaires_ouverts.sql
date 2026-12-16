-- =====================================================================
-- 0027 — Commentaires ouverts à tous les lecteurs (16/12/2026)
--
-- Demande de la direction : tout lecteur, connecté ou non, peut réagir
-- sous un article ; la rédaction garde un contrôle complet.
--
--  · un commentaire appartient soit à un compte (auteur_id), soit à un
--    visiteur identifié par un nom ou pseudonyme (auteur_nom) ;
--  · TOUT commentaire passe par la modération avant publication
--    (statut imposé « en_attente » par le serveur, jamais par le client) ;
--  · anti-spam en base : contrôle du texte (liens, répétitions), doublons,
--    quotas par visiteur, liste de blocage des visiteurs bannis ;
--  · la direction (DG + rédacteur en chef) peut modifier (l'original est
--    conservé) et supprimer définitivement (trace complète au journal).
--
-- Compatible avec le code déjà en ligne (aucune colonne retirée, aucune
-- signature existante changée) : appliquée AVANT le déploiement.
-- Le resserrement des droits de lecture vient ensuite (0028).
-- =====================================================================

-- 1. Auteur : compte OU nom de visiteur ---------------------------------
ALTER TABLE public.commentaires ALTER COLUMN auteur_id DROP NOT NULL;
ALTER TABLE public.commentaires
  ADD COLUMN IF NOT EXISTS auteur_nom text
    CHECK (auteur_nom IS NULL OR length(trim(auteur_nom)) BETWEEN 2 AND 60),
  ADD COLUMN IF NOT EXISTS contenu_original text,      -- texte d'origine si la rédaction a modifié
  ADD COLUMN IF NOT EXISTS modifie_par uuid REFERENCES public.profiles (id) ON DELETE SET NULL;
ALTER TABLE public.commentaires DROP CONSTRAINT IF EXISTS commentaires_auteur;
ALTER TABLE public.commentaires
  ADD CONSTRAINT commentaires_auteur CHECK (auteur_id IS NOT NULL OR auteur_nom IS NOT NULL);

-- Recherche par article et tri chronologique de la vue d'administration
CREATE INDEX IF NOT EXISTS commentaires_cree_idx ON public.commentaires (cree_le DESC);

-- 2. Visiteurs bloqués (bannissement sans compte) -----------------------
CREATE TABLE IF NOT EXISTS public.commentaires_bloques (
  empreinte text PRIMARY KEY CHECK (empreinte ~ '^[0-9a-f]{64}$'),
  motif     text NOT NULL CHECK (length(trim(motif)) >= 3),
  cree_par  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  cree_le   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.commentaires_bloques ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.commentaires_bloques FROM PUBLIC, anon, authenticated;

-- 3. Modération AVANT publication, pour tous --------------------------
CREATE OR REPLACE FUNCTION public.statut_commentaire_a_insertion()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  -- Décision de la direction (16/12/2026) : aucun commentaire n'est
  -- publié sans validation, quelle que soit la rubrique ou l'auteur.
  NEW.statut := 'en_attente';
  RETURN NEW;
END;
$$;

-- 4. Contrôle et nettoyage du texte (commun visiteurs / comptes) ------
CREATE OR REPLACE FUNCTION public.controler_texte_commentaire(p_contenu text)
RETURNS text LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE v text;
BEGIN
  -- Caractères de contrôle et invisibles retirés (hors saut de ligne)
  v := regexp_replace(coalesce(p_contenu, ''), '[\x01-\x09\x0B-\x1F\x7F\u200B-\u200F\u202A-\u202E\u2060-\u2064\uFEFF]', '', 'g');
  v := regexp_replace(v, '\r', '', 'g');
  v := regexp_replace(v, '\n{3,}', E'\n\n', 'g');   -- pas de grands blancs
  v := trim(v);
  IF length(v) < 2 OR length(v) > 2000 THEN
    RAISE EXCEPTION 'VALIDATION: le commentaire doit contenir entre 2 et 2000 caractères' USING ERRCODE = '22023';
  END IF;
  -- Liens : 2 au maximum (au-delà : profil de spam publicitaire)
  IF (SELECT count(*) FROM regexp_matches(v, '(https?://|www\.)', 'gi')) > 2 THEN
    RAISE EXCEPTION 'VALIDATION: deux liens au maximum par commentaire' USING ERRCODE = '22023';
  END IF;
  -- Remplissage artificiel (même caractère répété plus de 25 fois)
  IF v ~ '(.)\1{25,}' THEN
    RAISE EXCEPTION 'VALIDATION: texte répétitif refusé' USING ERRCODE = '22023';
  END IF;
  RETURN v;
END;
$$;

-- 5. Dépôt par un VISITEUR (sans compte) — appelé par le serveur seul --
CREATE OR REPLACE FUNCTION public.deposer_commentaire_visiteur(
  p_article   uuid,
  p_nom       text,
  p_contenu   text,
  p_parent    uuid,
  p_empreinte text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_nom     text := regexp_replace(trim(coalesce(p_nom, '')), '\s+', ' ', 'g');
  v_contenu text;
  v_id      uuid;
BEGIN
  IF p_empreinte IS NULL OR p_empreinte !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'VALIDATION: empreinte invalide' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.commentaires_bloques WHERE empreinte = p_empreinte) THEN
    RAISE EXCEPTION 'DROIT: vous ne pouvez plus commenter sur ce site' USING ERRCODE = '42501';
  END IF;

  -- Nom ou pseudonyme : 2 à 60 caractères, sans balise ni lien ni nom réservé
  IF length(v_nom) < 2 OR length(v_nom) > 60 THEN
    RAISE EXCEPTION 'VALIDATION: nom ou pseudonyme de 2 à 60 caractères' USING ERRCODE = '22023';
  END IF;
  IF v_nom ~ '[<>{}\[\]"`\\/=@]' OR v_nom ~* '(https?:|www\.|\.(com|net|org|cd|fr)\M)' THEN
    RAISE EXCEPTION 'VALIDATION: nom ou pseudonyme invalide' USING ERRCODE = '22023';
  END IF;
  IF v_nom ~* '(r[eé]daction|destin[eé]es ?30|administrat|mod[eé]rat|directeur|\madmin\M)' THEN
    RAISE EXCEPTION 'VALIDATION: ce nom est réservé à la rédaction' USING ERRCODE = '22023';
  END IF;

  v_contenu := public.controler_texte_commentaire(p_contenu);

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

  -- Doublon : même texte du même visiteur dans les 24 h
  IF EXISTS (
    SELECT 1 FROM public.commentaires
     WHERE empreinte_ip = p_empreinte AND contenu = v_contenu AND cree_le > now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'VALIDATION: ce commentaire a déjà été envoyé' USING ERRCODE = '22023';
  END IF;

  -- Fréquence : 3 commentaires / 10 min et 15 / jour par visiteur
  IF NOT public.consommer_quota('commentaire_visiteur', p_empreinte, 3, 10)
     OR NOT public.consommer_quota('commentaire_visiteur_jour', p_empreinte, 15, 1440) THEN
    RAISE EXCEPTION 'FREQUENCE: trop de commentaires — réessayez plus tard' USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.commentaires (article_id, auteur_id, auteur_nom, parent_id, contenu, empreinte_ip)
  VALUES (p_article, NULL, v_nom, p_parent, v_contenu, p_empreinte)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- 6. Dépôt par un COMPTE connecté : mêmes contrôles anti-spam ---------
CREATE OR REPLACE FUNCTION public.deposer_commentaire(
  p_article   uuid,
  p_contenu   text,
  p_parent    uuid DEFAULT NULL,
  p_ip        text DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid     uuid := auth.uid();
  v_ok      boolean;
  v_id      uuid;
  v_hash    text := coalesce(p_ip, NULLIF(current_setting('app.ip_hash', true), ''));
  v_contenu text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'DROIT: connexion requise pour commenter' USING ERRCODE = '42501';
  END IF;
  SELECT NOT banni AND actif INTO v_ok FROM public.profiles WHERE id = v_uid;
  IF v_ok IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'DROIT: compte inactif ou banni' USING ERRCODE = '42501';
  END IF;

  v_contenu := public.controler_texte_commentaire(p_contenu);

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
  IF EXISTS (
    SELECT 1 FROM public.commentaires
     WHERE auteur_id = v_uid AND contenu = v_contenu AND cree_le > now() - interval '24 hours'
  ) THEN
    RAISE EXCEPTION 'VALIDATION: ce commentaire a déjà été envoyé' USING ERRCODE = '22023';
  END IF;

  -- Fréquence : 10 commentaires / 10 minutes par compte
  IF NOT public.consommer_quota('commentaire', v_uid::text, 10, 10) THEN
    RAISE EXCEPTION 'FREQUENCE: trop de commentaires — réessayez dans quelques minutes' USING ERRCODE = '55000';
  END IF;

  -- empreinte_ip : n'est conservée que si c'est une empreinte HMAC (jamais une IP en clair)
  INSERT INTO public.commentaires (article_id, auteur_id, parent_id, contenu, empreinte_ip)
  VALUES (p_article, v_uid, p_parent, v_contenu,
          CASE WHEN v_hash ~ '^[0-9a-f]{64}$' THEN v_hash ELSE NULL END)
  RETURNING id INTO v_id;
  RETURN v_id;
END;
$$;

-- 7. Modification par la direction (l'original est conservé) ----------
CREATE OR REPLACE FUNCTION public.modifier_commentaire(p_commentaire uuid, p_contenu text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_c public.commentaires%ROWTYPE; v_contenu text;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: modification réservée à la direction' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_c FROM public.commentaires WHERE id = p_commentaire FOR UPDATE;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;
  v_contenu := public.controler_texte_commentaire(p_contenu);
  IF v_contenu = v_c.contenu THEN RETURN; END IF;

  UPDATE public.commentaires
     SET contenu = v_contenu,
         contenu_original = coalesce(contenu_original, v_c.contenu),  -- premier texte d'origine gardé
         modifie_par = auth.uid()
   WHERE id = p_commentaire;

  PERFORM public.journaliser('modification_commentaire', 'commentaire', p_commentaire::text,
    jsonb_build_object('avant', v_c.contenu, 'apres', v_contenu, 'article_id', v_c.article_id));
END;
$$;

-- 8. Suppression définitive par la direction (trace complète gardée) --
CREATE OR REPLACE FUNCTION public.supprimer_commentaire(p_commentaire uuid, p_motif text DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_c public.commentaires%ROWTYPE; v_n int;
BEGIN
  IF NOT public.est_direction() THEN
    RAISE EXCEPTION 'DROIT: suppression réservée à la direction' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO v_c FROM public.commentaires WHERE id = p_commentaire FOR UPDATE;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;

  -- Les réponses à ce commentaire partent avec lui (clé étrangère en cascade)
  SELECT count(*) INTO v_n FROM public.commentaires WHERE parent_id = p_commentaire;

  -- Trace AVANT suppression : texte, auteur, article, statut (l'audit en garde mémoire)
  PERFORM public.journaliser('suppression_commentaire', 'commentaire', p_commentaire::text,
    jsonb_build_object('contenu', v_c.contenu, 'auteur_id', v_c.auteur_id, 'auteur_nom', v_c.auteur_nom,
                       'article_id', v_c.article_id, 'statut', v_c.statut, 'cree_le', v_c.cree_le,
                       'reponses_supprimees', v_n, 'motif', p_motif));
  DELETE FROM public.commentaires WHERE id = p_commentaire;
  RETURN 1 + v_n;
END;
$$;

-- 9. Bannissement : compte OU visiteur (liste de blocage) -------------
CREATE OR REPLACE FUNCTION public.bannir_auteur(p_commentaire uuid, p_motif text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_c public.commentaires%ROWTYPE;
BEGIN
  IF NOT public.est_moderateur() THEN
    RAISE EXCEPTION 'DROIT: modération réservée à la rédaction' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motif,''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif de bannissement obligatoire' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO v_c FROM public.commentaires WHERE id = p_commentaire;
  IF v_c.id IS NULL THEN RAISE EXCEPTION 'VALIDATION: commentaire introuvable' USING ERRCODE = '22023'; END IF;

  IF v_c.auteur_id IS NOT NULL THEN
    UPDATE public.profiles SET banni = true WHERE id = v_c.auteur_id;
    PERFORM public.journaliser('bannissement', 'profile', v_c.auteur_id::text,
                               jsonb_build_object('motif', p_motif, 'commentaire', p_commentaire::text));
  ELSIF v_c.empreinte_ip ~ '^[0-9a-f]{64}$' THEN
    INSERT INTO public.commentaires_bloques (empreinte, motif, cree_par)
    VALUES (v_c.empreinte_ip, trim(p_motif), auth.uid())
    ON CONFLICT (empreinte) DO NOTHING;
    PERFORM public.journaliser('bannissement_visiteur', 'commentaire', p_commentaire::text,
                               jsonb_build_object('motif', p_motif, 'auteur_nom', v_c.auteur_nom));
  ELSE
    RAISE EXCEPTION 'VALIDATION: auteur impossible à identifier pour ce commentaire' USING ERRCODE = '22023';
  END IF;
END;
$$;

-- 10. Droits d'exécution ---------------------------------------------
REVOKE EXECUTE ON FUNCTION public.controler_texte_commentaire(text) FROM PUBLIC, anon, authenticated;
-- Dépôt visiteur : serveur seul (empreinte calculée côté serveur, jamais par l'appelant)
REVOKE EXECUTE ON FUNCTION public.deposer_commentaire_visiteur(uuid, text, text, uuid, text) FROM PUBLIC, anon, authenticated;
-- Modification / suppression : connectés, contrôle de rôle DANS la fonction
REVOKE EXECUTE ON FUNCTION public.modifier_commentaire(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.modifier_commentaire(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.supprimer_commentaire(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.supprimer_commentaire(uuid, text) TO authenticated;
