-- =====================================================================
-- 0026 — Compteur de vues fiable (durcissement du 16/12/2026)
--
-- Avant : incrementer_vue était appelable par n'importe qui via l'API
-- publique, avec une « empreinte » choisie par l'appelant → gonflement
-- illimité des statistiques.
--
-- Maintenant :
--  · une vue = un visiteur (empreinte calculée PAR LE SERVEUR, hachée
--    avec un secret, jamais l'adresse IP en clair) × un article × un jour ;
--  · la table vues_uniques garde ces empreintes 2 jours puis les purge ;
--  · quota de 30 appels / 10 min par empreinte (en plus du quota par IP
--    appliqué par le serveur) ;
--  · la fonction n'est plus exécutable que par le serveur (rôle de
--    connexion), comme consommer_quota (0024).
-- Migration additive : la colonne articles.vues garde ses valeurs.
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.vues_uniques (
  article_id uuid NOT NULL REFERENCES public.articles (id) ON DELETE CASCADE,
  -- HMAC-SHA256 hexadécimal (64 caractères) calculé côté serveur
  empreinte  text NOT NULL CHECK (empreinte ~ '^[0-9a-f]{64}$'),
  jour       date NOT NULL DEFAULT ((now() AT TIME ZONE 'Africa/Kinshasa')::date),
  PRIMARY KEY (article_id, empreinte, jour)
);
CREATE INDEX IF NOT EXISTS vues_uniques_jour_idx ON public.vues_uniques (jour);

-- Table d'infrastructure : aucun accès applicatif direct
ALTER TABLE public.vues_uniques ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vues_uniques FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.incrementer_vue(p_slug text, p_empreinte text)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_id   uuid;
  v_vues int;
BEGIN
  -- Entrées : slug borné, empreinte au format HMAC hexadécimal uniquement
  IF p_slug IS NULL OR length(trim(p_slug)) = 0 OR length(p_slug) > 200 THEN
    RAISE EXCEPTION 'VALIDATION: slug absent' USING ERRCODE = '22023';
  END IF;
  IF p_empreinte IS NULL OR p_empreinte !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'VALIDATION: empreinte invalide' USING ERRCODE = '22023';
  END IF;
  IF NOT public.consommer_quota('vues', p_empreinte, 30, 10) THEN
    RAISE EXCEPTION 'FREQUENCE: trop de requêtes, réessayez plus tard' USING ERRCODE = '55000';
  END IF;

  -- Seuls les articles publiés et visibles comptent
  SELECT id, vues INTO v_id, v_vues
    FROM public.articles
   WHERE slug = p_slug
     AND statut = 'publie'
     AND (publie_le IS NULL OR publie_le <= now());
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'VALIDATION: article introuvable' USING ERRCODE = '22023';
  END IF;

  -- Une seule vue par visiteur, par article et par jour
  INSERT INTO public.vues_uniques (article_id, empreinte)
  VALUES (v_id, p_empreinte)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
    UPDATE public.articles SET vues = vues + 1 WHERE id = v_id RETURNING vues INTO v_vues;
  END IF;

  -- Purge occasionnelle (≈ 1 appel sur 50) des empreintes de plus de 2 jours
  IF random() < 0.02 THEN
    DELETE FROM public.vues_uniques
     WHERE jour < ((now() AT TIME ZONE 'Africa/Kinshasa')::date - 2);
  END IF;

  RETURN v_vues;
END;
$$;

-- Réservée au serveur (appel sous le rôle de connexion, voir db.ts)
REVOKE EXECUTE ON FUNCTION public.incrementer_vue(text, text) FROM PUBLIC, anon, authenticated;
