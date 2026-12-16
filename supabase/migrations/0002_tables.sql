-- =====================================================================
-- DESTINÉES30.NET — migration0002 : tables (dictionnaire du cahier, §5)
-- profiles · rubriques · sous_rubriques · articles · article_revisions ·
-- mots_cles (+ liaison) · medias · commentaires · push_subscriptions ·
-- push_envois (+ destinataires) · demandes_droit_reponse · audit_logs ·
-- newsletter_abonnes · settings · rate_limits (infrastructure)
-- =====================================================================

-- ---------------------------------------------------------------------
-- Comptes (Supabase Auth : la table auth.users est créée par Supabase ;
-- le harness de test la fournit aussi). Email nullable : le cahier ne
-- fournit pas d'adresse — champ « à compléter » (aucune invention).
-- ---------------------------------------------------------------------
CREATE TABLE public.profiles (
  id               uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  email            text UNIQUE,
  nom_complet      text NOT NULL CHECK (length(trim(nom_complet)) >= 2),
  role             text NOT NULL DEFAULT 'lecteur'
                   CHECK (role IN ('directeur_general','redacteur_en_chef','journaliste','moderateur','lecteur')),
  telephone        text,
  biographie       text,
  actif            boolean NOT NULL DEFAULT true,   -- désactivation
  banni            boolean NOT NULL DEFAULT false,  -- bannissement commentaires
  invite_token     text UNIQUE,
  invite_expire_le timestamptz,
  invite_use_le    timestamptz,
  cree_le          timestamptz NOT NULL DEFAULT now(),
  modifie_le       timestamptz NOT NULL DEFAULT now()
);
-- Compte Directeur général UNIQUE (cible d'acceptation du cahier)
CREATE UNIQUE INDEX profiles_dg_unique ON public.profiles (role) WHERE role = 'directeur_general';
CREATE INDEX profiles_role_idx ON public.profiles (role);
CREATE INDEX profiles_invite_idx ON public.profiles (invite_token) WHERE invite_token IS NOT NULL;

-- ---------------------------------------------------------------------
-- Taxonomie — article2 du cahier de décharge (14 rubriques en seed0006)
-- ---------------------------------------------------------------------
CREATE TABLE public.rubriques (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug            text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  nom             text NOT NULL CHECK (length(trim(nom)) >= 2),
  description     text,
  couleur         text CHECK (couleur IS NULL OR couleur ~ '^#[0-9a-fA-F]{6}$'),
  ordre           int NOT NULL UNIQUE CHECK (ordre > 0),
  actif           boolean NOT NULL DEFAULT true,
  pre_moderation  boolean NOT NULL DEFAULT false, -- pré-modération par rubrique (spec)
  cree_le         timestamptz NOT NULL DEFAULT now(),
  modifie_le      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.sous_rubriques (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rubrique_id uuid NOT NULL REFERENCES public.rubriques (id) ON DELETE CASCADE,
  slug        text NOT NULL CHECK (slug ~ '^[a-z0-9-]+$'),
  nom         text NOT NULL,
  ordre       int NOT NULL DEFAULT 1 CHECK (ordre > 0),
  cree_le     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (rubrique_id, slug),
  UNIQUE (rubrique_id, ordre)
);

-- ---------------------------------------------------------------------
-- Articles — modèle du cahier §4.5 (typage strict partagé)
-- ---------------------------------------------------------------------
CREATE TABLE public.articles (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug               text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9-]+$'),
  titre              text NOT NULL CHECK (length(trim(titre)) >= 3),
  chapo              text NOT NULL CHECK (length(trim(chapo)) >= 10),
  contenu            jsonb NOT NULL,                       -- document TipTap structuré
  rubrique_id        uuid NOT NULL REFERENCES public.rubriques (id) ON DELETE RESTRICT,
  sous_rubrique_id   uuid REFERENCES public.sous_rubriques (id) ON DELETE SET NULL,
  auteur_id          uuid NOT NULL REFERENCES public.profiles (id) ON DELETE RESTRICT, -- signature art.5
  validateur_id      uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  type               text NOT NULL DEFAULT 'fait' CHECK (type IN ('fait','opinion','analyse')), -- art.4
  urgent             boolean NOT NULL DEFAULT false,
  statut             text NOT NULL DEFAULT 'brouillon'
                     CHECK (statut IN ('brouillon','en_relecture','publie','retire')),
  publie_le          timestamptz,        -- futur = programmation
  rectifie_le        timestamptz,
  retire_le          timestamptz,
  motif_retrait      text,
  meta_description   text,
  image_url          text,
  legende            text,
  credit             text,
  vues               int NOT NULL DEFAULT 0 CHECK (vues >= 0),
  derniere_sauvegarde_le timestamptz,    -- auto-save30 s (F-22)
  recherche          tsvector GENERATED ALWAYS AS (
                       to_tsvector('french'::regconfig, titre || ' ' || chapo || ' ' || contenu::text)
                     ) STORED,
  cree_le            timestamptz NOT NULL DEFAULT now(),
  modifie_le         timestamptz NOT NULL DEFAULT now(),
  -- retrait ⇒ motif obligatoire (F-29)
  CONSTRAINT articles_retrait_motif CHECK (statut <> 'retire' OR length(trim(coalesce(motif_retrait,''))) >= 3),
  -- publié/retiré ⇒ date de publication
  CONSTRAINT articles_publie_date CHECK (statut NOT IN ('publie','retire') OR publie_le IS NOT NULL),
  -- retrait ⇒ date de retrait
  CONSTRAINT articles_retire_date CHECK (statut <> 'retire' OR retire_le IS NOT NULL)
);

CREATE TABLE public.article_revisions (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  version    int NOT NULL CHECK (version > 0),
  snapshot   jsonb NOT NULL,
  auteur_id  uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  motif      text,
  cree_le    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (article_id, version)
);

-- ---------------------------------------------------------------------
-- Mots-clés (plusieurs par article)
-- ---------------------------------------------------------------------
CREATE TABLE public.mots_cles (
  id      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  libelle text NOT NULL UNIQUE CHECK (libelle = lower(libelle) AND length(libelle) BETWEEN 2 AND 60),
  cree_le timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.articles_mots_cles (
  article_id  uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  mot_cle_id  uuid NOT NULL REFERENCES public.mots_cles (id) ON DELETE CASCADE,
  PRIMARY KEY (article_id, mot_cle_id)
);

-- ---------------------------------------------------------------------
-- Médias (bibliothèque Supabase Storage)
-- ---------------------------------------------------------------------
CREATE TABLE public.medias (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chemin      text NOT NULL UNIQUE,          -- chemin dans le bucket
  bucket      text NOT NULL DEFAULT 'medias',
  alt         text NOT NULL CHECK (length(trim(alt)) >= 3),  -- texte alternatif OBLIGATOIRE
  legende     text,
  credit      text,
  mime_type   text NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp','image/avif')),
  taille_octets int NOT NULL CHECK (taille_octets BETWEEN 1 AND 10485760), -- ≤10 Mo
  largeur     int CHECK (largeur IS NULL OR largeur > 0),
  hauteur     int CHECK (hauteur IS NULL OR hauteur > 0),
  auteur_id   uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  cree_le     timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Commentaires (authentifiés — spec)
-- ---------------------------------------------------------------------
CREATE TABLE public.commentaires (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id     uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  auteur_id      uuid NOT NULL REFERENCES public.profiles (id) ON DELETE CASCADE,
  parent_id      uuid REFERENCES public.commentaires (id) ON DELETE CASCADE,
  contenu        text NOT NULL CHECK (length(trim(contenu)) BETWEEN 2 AND 2000),
  statut         text NOT NULL DEFAULT 'en_attente'
                 CHECK (statut IN ('en_attente','approuve','refuse','signale','masque')),
  motif          text,
  signalements   int NOT NULL DEFAULT 0 CHECK (signalements >= 0),
  empreinte_ip   text,                  -- SHA-256 salé, jamais l'IP brute
  cree_le        timestamptz NOT NULL DEFAULT now(),
  modifie_le     timestamptz NOT NULL DEFAULT now(),
  -- refus / masquage ⇒ motif
  CONSTRAINT commentaires_motif CHECK (statut NOT IN ('refuse','masque') OR length(trim(coalesce(motif,''))) >= 3)
);

-- ---------------------------------------------------------------------
-- Push — abonnements et journal des envois (spec « Notifications push »)
-- ---------------------------------------------------------------------
CREATE TABLE public.push_subscriptions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  endpoint         text NOT NULL UNIQUE CHECK (length(endpoint) > 20),
  p256dh           text NOT NULL,
  auth             text NOT NULL,
  rubriques        text[] NOT NULL DEFAULT '{}',   -- slugs suivis
  urgent           boolean NOT NULL DEFAULT false, -- option « Urgent »
  user_id          uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  appareil         text,
  actif            boolean NOT NULL DEFAULT true,
  dernier_envoi_le timestamptz,        -- fréquence max1/h (sauf Urgent)
  dernier_acces_le timestamptz,
  cree_le          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.push_envois (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  message_id    uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(), -- anti-doublon
  article_id    uuid REFERENCES public.articles (id) ON DELETE SET NULL,
  rubrique      text,
  titre         text NOT NULL,
  chapo_140     text NOT NULL CHECK (length(chapo_140) <= 140), -- chapô ≤140 car.
  image_url     text,
  lien          text NOT NULL,
  urgent        boolean NOT NULL DEFAULT false,
  statut        text NOT NULL DEFAULT 'en_attente'
                CHECK (statut IN ('en_attente','envoye','echec','annule')),
  destinataires int NOT NULL DEFAULT 0 CHECK (destinataires >= 0),
  clics         int NOT NULL DEFAULT 0 CHECK (clics >= 0),
  erreur        text,
  cree_le       timestamptz NOT NULL DEFAULT now(),
  envoye_le     timestamptz
);

CREATE TABLE public.push_envois_destinataires (
  envoi_id       uuid NOT NULL REFERENCES public.push_envois (id) ON DELETE CASCADE,
  subscription_id uuid NOT NULL REFERENCES public.push_subscriptions (id) ON DELETE CASCADE,
  statut         text NOT NULL
                 CHECK (statut IN ('envoye','ignore_frequent','ignore_rubrique','expire','echec')),
  erreur         text,
  clic_le        timestamptz,
  cree_le        timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (envoi_id, subscription_id)
);

-- ---------------------------------------------------------------------
-- Droit de réponse (art.4)
-- ---------------------------------------------------------------------
CREATE TABLE public.demandes_droit_reponse (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  demandeur_nom    text NOT NULL CHECK (length(trim(demandeur_nom)) >= 2),
  organisation     text,
  contact          text NOT NULL CHECK (position('@' in contact) > 0), -- e-mail
  article_id       uuid REFERENCES public.articles (id) ON DELETE SET NULL,
  texte_demande    text NOT NULL CHECK (length(trim(texte_demande)) >= 20),
  statut           text NOT NULL DEFAULT 'recue'
                   CHECK (statut IN ('recue','en_cours','traitee','publiee','rejettee')),
  reponse_publiee  text,
  traite_par       uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  traite_le        timestamptz,
  motif_rejet      text,
  empreinte_ip     text,
  cree_le          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT droit_rejet_motif CHECK (statut <> 'rejettee' OR length(trim(coalesce(motif_rejet,''))) >= 3),
  CONSTRAINT droit_reponse_statut CHECK (statut <> 'publiee' OR reponse_publiee IS NOT NULL)
);

-- ---------------------------------------------------------------------
-- Journal d'audit IMMUABLE (art.5) — aucun FK : survit à toute suppression
-- ---------------------------------------------------------------------
CREATE TABLE public.audit_logs (
  id            bigserial PRIMARY KEY,
  acteur_id     uuid,                 -- NULL = action système
  acteur_role   text NOT NULL DEFAULT 'systeme',
  action        text NOT NULL,
  cible_type    text,
  cible_id      text,
  details       jsonb,
  empreinte_ip  text,
  cree_le       timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Newsletter — double opt-in (optionnelle V1, en dernier)
-- ---------------------------------------------------------------------
CREATE TABLE public.newsletter_abonnes (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email        text NOT NULL UNIQUE CHECK (email = lower(email) AND position('@' in email) > 1),
  statut       text NOT NULL DEFAULT 'en_attente'
               CHECK (statut IN ('en_attente','confirme','desabonne')),
  token        text UNIQUE,
  confirme_le  timestamptz,
  desabonne_le timestamptz,
  empreinte_ip text,
  cree_le      timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Réglages du site (clé/valeur) — aucun secret ici (secrets = variables
-- d'environnement, annexe2 du cahier)
-- ---------------------------------------------------------------------
CREATE TABLE public.settings (
  cle         text PRIMARY KEY CHECK (cle ~ '^[a-z0-9_.]+$'),
  valeur      jsonb NOT NULL,
  modifie_par uuid REFERENCES public.profiles (id) ON DELETE SET NULL,
  modifie_le  timestamptz NOT NULL DEFAULT now()
);

-- ---------------------------------------------------------------------
-- Limitation de fréquence (infrastructure — jamais exposée au public)
-- ---------------------------------------------------------------------
CREATE TABLE public.rate_limits (
  id        bigserial PRIMARY KEY,
  route     text NOT NULL,
  empreinte text NOT NULL,
  fenetre   timestamptz NOT NULL,
  nb        int NOT NULL DEFAULT 0 CHECK (nb >= 0),
  UNIQUE (route, empreinte, fenetre)
);
