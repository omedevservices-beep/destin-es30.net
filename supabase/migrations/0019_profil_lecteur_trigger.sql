-- =====================================================================
-- REVUE v2 — point6 : profil lecteur créé MÊME avec confirmation par
-- e-mail. Un trigger AFTER INSERT sur auth.users (GoTrue crée le
-- compte AVANT la confirmation) pose le profil 'lecteur' immédiatement
-- → la connexion après confirmation trouve son profil.
--   · accepter_invitation : un profil lecteur auto-créé est PROMU au
--     rôle invité (au lieu de « un profil existe déjà »).
--   · service_role reçoit l'exécution de TOUTES les fonctions du
--     schéma public (rôle serveur — revue complète point8).
-- =====================================================================

--1. Profil lecteur à l'inscription (confirmée OU en attente).
CREATE OR REPLACE FUNCTION public.profil_lecteur_a_inscription()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_nom text;
  v_email text;
BEGIN
  v_nom := coalesce(
    nullif(trim(coalesce(NEW.raw_user_meta_data->>'nom_complet', '')), ''),
    split_part(coalesce(NEW.email, ''), '@', 1)
  );
  IF length(v_nom) < 2 THEN
    v_nom := 'Lecteur';
  END IF;
  v_email := CASE WHEN NEW.email IS NULL THEN NULL ELSE lower(NEW.email) END;

  INSERT INTO public.profiles (id, email, nom_complet, role, actif)
  VALUES (NEW.id, v_email, v_nom, 'lecteur', true)
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN unique_violation THEN
  RETURN NEW; -- profil déjà présent pour cet e-mail : ne rien écraser
END;
$$;

DROP TRIGGER IF EXISTS profiles_depuis_inscription ON auth.users;
CREATE TRIGGER profiles_depuis_inscription
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.profil_lecteur_a_inscription();

--2. accepter_invitation : promotion du profil lecteur auto-créé.
CREATE OR REPLACE FUNCTION public.accepter_invitation(p_token text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_inv public.invitations%ROWTYPE;
  v_uid uuid := auth.uid();
  v_nom text;
  v_profil public.profiles%ROWTYPE;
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

  v_nom := coalesce(v_inv.nom_complet, split_part(v_inv.email, '@', 1));
  SELECT * INTO v_profil FROM public.profiles WHERE id = v_uid FOR UPDATE;

  IF v_profil.id IS NULL THEN
    INSERT INTO public.profiles (id, email, nom_complet, role, actif)
    VALUES (v_uid, v_inv.email, v_nom, v_inv.role, true);
  ELSIF v_profil.role = 'lecteur' THEN
    -- Profil lecteur auto-créé au moment de l'inscription (trigger
    -- auth.users) : promotion au rôle de l'invitation.
    UPDATE public.profiles
       SET role = v_inv.role,
           email = v_inv.email,
           nom_complet = v_nom,
           actif = true,
           modifie_le = now()
     WHERE id = v_uid;
  ELSE
    RAISE EXCEPTION 'CONFLIT: un profil existe déjà pour ce compte' USING ERRCODE = '55000';
  END IF;

  UPDATE public.invitations SET use_le = now() WHERE id = v_inv.id;

  PERFORM public.journaliser('invitation_acceptee', 'profile', v_uid::text,
    jsonb_build_object('email', v_inv.email, 'role', v_inv.role));
  RETURN v_uid;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.accepter_invitation(text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.accepter_invitation(text) TO authenticated;

--3. Revue globale (point8) : le rôle serveur exécute toutes les
--   fonctions du schéma public.
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO service_role;

--4. La fonction trigger n'est pas un point d'API : elle n'est invoquée
--   que par le trigger — aucun rôle applicatif ne doit l'appeler
--   directement (service_role garde l'exécution, comme toutes les
--   fonctions du schéma public, cf. revue point8).
REVOKE EXECUTE ON FUNCTION public.profil_lecteur_a_inscription()
  FROM PUBLIC, anon, authenticated;
