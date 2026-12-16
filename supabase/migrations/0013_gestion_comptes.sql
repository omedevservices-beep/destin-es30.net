-- =====================================================================
-- 0013 — GESTION DES COMPTES (cahier F-40 « Inviter, désactiver,
--        réinitialiser les accès » — Must) + changement de rôle.
--        Toutes les écritures sont des RPC SECURITY DEFINER gardées par
--        est_directeur() (directeur général SEULEMENT) — profiles n'a
--        aucune policy d'écriture (écriture = RPC only).
--        L'invitation ne touche PAS auth.users : la personne d'abord
--        signe up via Supabase Auth, puis accepte avec son jeton.
-- =====================================================================

CREATE TABLE public.invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL UNIQUE CHECK (email = lower(email) AND position('@' in email) > 1),
  role          text NOT NULL DEFAULT 'lecteur'
                CHECK (role IN ('directeur_general','redacteur_en_chef','journaliste','moderateur','lecteur')),
  nom_complet   text,
  token         text NOT NULL UNIQUE,
  expire_le     timestamptz NOT NULL,
  use_le        timestamptz,
  invite_par    uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  cree_le       timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.invitations FROM anon, authenticated;
-- (aucune policy : accès exclusif via les RPC SECURITY DEFINER)

-- Inviter (DG) : jeton valable72 h, une seule invitation active par e-mail
CREATE OR REPLACE FUNCTION public.inviter_utilisateur(
  p_email text,
  p_role text DEFAULT 'lecteur',
  p_nom text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_jeton text;
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: invitation réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  IF p_email IS NULL OR position('@' in p_email) < 2 THEN
    RAISE EXCEPTION 'VALIDATION: e-mail invalide' USING ERRCODE = '22023';
  END IF;
  IF p_role NOT IN ('directeur_general','redacteur_en_chef','journaliste','moderateur','lecteur') THEN
    RAISE EXCEPTION 'VALIDATION: rôle invalide' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE email = lower(p_email)) THEN
    RAISE EXCEPTION 'CONFLIT: un compte existe déjà pour cet e-mail (utilisez changer_role_utilisateur)'
      USING ERRCODE = '55000';
  END IF;

  v_jeton := encode(gen_random_bytes(32), 'hex');
  INSERT INTO public.invitations (email, role, nom_complet, token, expire_le, invite_par)
  VALUES (lower(p_email), p_role, p_nom, v_jeton, now() + interval '72 hours', auth.uid())
  ON CONFLICT (email) DO UPDATE
    SET role = EXCLUDED.role,
        nom_complet = EXCLUDED.nom_complet,
        token = EXCLUDED.token,
        expire_le = EXCLUDED.expire_le,
        use_le = NULL,
        invite_par = EXCLUDED.invite_par;

  PERFORM public.journaliser('invitation', 'profile', lower(p_email),
    jsonb_build_object('role', p_role, 'expire_le', now() + interval '72 hours'));
  RETURN v_jeton;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.inviter_utilisateur(text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.inviter_utilisateur(text, text, text) TO authenticated;

-- Accepter (le candidat, APRÈS son inscription Supabase Auth) : le profil
-- est créé avec le rôle de l'invitation. auth.uid() fait foi.
CREATE OR REPLACE FUNCTION public.accepter_invitation(p_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_uid uuid := auth.uid();
  v_nom text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'DROIT: connexion requise pour accepter une invitation' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_inv FROM public.invitations
   WHERE token = p_token AND use_le IS NULL AND expire_le > now()
   FOR UPDATE;
  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: invitation invalide ou expirée' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid) THEN
    RAISE EXCEPTION 'CONFLIT: un profil existe déjà pour ce compte' USING ERRCODE = '55000';
  END IF;

  v_nom := coalesce(v_inv.nom_complet, split_part(v_inv.email, '@', 1));
  INSERT INTO public.profiles (id, email, nom_complet, role, actif)
  VALUES (v_uid, v_inv.email, v_nom, v_inv.role, true);
  UPDATE public.invitations SET use_le = now() WHERE id = v_inv.id;

  PERFORM public.journaliser('invitation_acceptee', 'profile', v_uid::text,
    jsonb_build_object('email', v_inv.email, 'role', v_inv.role));
  RETURN v_uid;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.accepter_invitation(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.accepter_invitation(text) TO authenticated;

-- Désactivation (DG) : le compte ne peut plus agir (gardes « compte
-- inactif » déjà présentes dans les RPC métier).
CREATE OR REPLACE FUNCTION public.desactiver_utilisateur(p_utilisateur uuid, p_motif text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: désactivation réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  IF length(trim(coalesce(p_motif, ''))) < 3 THEN
    RAISE EXCEPTION 'VALIDATION: motif de désactivation obligatoire' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET actif = false WHERE id = p_utilisateur;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VALIDATION: compte introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM public.journaliser('desactivation', 'profile', p_utilisateur::text,
    jsonb_build_object('motif', p_motif));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.desactiver_utilisateur(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.desactiver_utilisateur(uuid, text) TO authenticated;

-- Réactivation (DG)
CREATE OR REPLACE FUNCTION public.reactiver_utilisateur(p_utilisateur uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: réactivation réservée au directeur général' USING ERRCODE = '42501';
  END IF;
  UPDATE public.profiles SET actif = true WHERE id = p_utilisateur;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'VALIDATION: compte introuvable' USING ERRCODE = '22023';
  END IF;
  PERFORM public.journaliser('reactivation', 'profile', p_utilisateur::text, '{}'::jsonb);
END;
$$;
REVOKE EXECUTE ON FUNCTION public.reactiver_utilisateur(uuid) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.reactiver_utilisateur(uuid) TO authenticated;

-- Changement de rôle (DG) — la contrainte profiles_dg_unique protège
-- l'unicité du directeur général (23505 → conflit).
CREATE OR REPLACE FUNCTION public.changer_role_utilisateur(p_utilisateur uuid, p_role text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_ancien text;
BEGIN
  IF NOT public.est_directeur() THEN
    RAISE EXCEPTION 'DROIT: changement de rôle réservé au directeur général' USING ERRCODE = '42501';
  END IF;
  IF p_role NOT IN ('directeur_general','redacteur_en_chef','journaliste','moderateur','lecteur') THEN
    RAISE EXCEPTION 'VALIDATION: rôle invalide' USING ERRCODE = '22023';
  END IF;
  SELECT role INTO v_ancien FROM public.profiles WHERE id = p_utilisateur;
  IF v_ancien IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: compte introuvable' USING ERRCODE = '22023';
  END IF;
  BEGIN
    UPDATE public.profiles SET role = p_role WHERE id = p_utilisateur;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'CONFLIT: un directeur général unique est déjà en place' USING ERRCODE = '55000';
  END;
  PERFORM public.journaliser('changement_de_role', 'profile', p_utilisateur::text,
    jsonb_build_object('ancien', v_ancien, 'nouveau', p_role));
END;
$$;
REVOKE EXECUTE ON FUNCTION public.changer_role_utilisateur(uuid, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.changer_role_utilisateur(uuid, text) TO authenticated;
