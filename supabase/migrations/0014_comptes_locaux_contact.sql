-- =====================================================================
-- 0014 — Authentification locale (dev/test/e2e, hors GoTrue) +
--       messages de contact.
--   · comptes_locaux : vérification de mot de passe scrypt lorsque
--     AUTH_MODE=local (aucun GoTrue disponible). En production
--     (AUTH_MODE=goTrue) cette table reste ignorée.
--   · reinitialisations : jetons de réinitialisation du mot de passe
--     (mode local ; mode GoTrue = /auth/v1/recover géré par Supabase).
--   · messages_contact : boîte de réception du formulaire de contact.
-- Aucun secret en base : hachages scrypt uniquement.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.comptes_locaux (
  id               uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email            text NOT NULL UNIQUE,
  mot_de_passe_hash text NOT NULL,
  cree_le          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.reinitialisations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  utilisateur_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  jeton_hash    text NOT NULL UNIQUE,
  expire_le     timestamptz NOT NULL,
  utilise_le    timestamptz,
  cree_le       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.messages_contact (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nom      text NOT NULL CHECK (length(trim(nom)) >= 2),
  email    text NOT NULL,
  sujet    text NOT NULL CHECK (length(trim(sujet)) >= 3),
  message  text NOT NULL CHECK (length(trim(message)) >= 10),
  lu       boolean NOT NULL DEFAULT false,
  cree_le  timestamptz NOT NULL DEFAULT now()
);

-- Secrets d'auth : aucun accès applicatif (service_role seul).
REVOKE ALL ON public.comptes_locaux FROM anon, authenticated;
REVOKE ALL ON public.reinitialisations FROM anon, authenticated;

-- Contact : dépôt anonyme contrôlé, lecture direction uniquement.
ALTER TABLE public.messages_contact ENABLE ROW LEVEL SECURITY;

CREATE POLICY messages_contact_insert ON public.messages_contact
  FOR INSERT TO anon, authenticated
  WITH CHECK (
    length(trim(nom)) >= 2
    AND email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    AND length(trim(sujet)) >= 3
    AND length(trim(message)) >= 10
  );

CREATE POLICY messages_contact_select ON public.messages_contact
  FOR SELECT USING (public.est_direction());

GRANT INSERT ON public.messages_contact TO anon, authenticated;
GRANT SELECT ON public.messages_contact TO authenticated;
REVOKE ALL ON public.messages_contact FROM anon;

-- Journal des connexions locales déjà couvert par noter_connexion().
