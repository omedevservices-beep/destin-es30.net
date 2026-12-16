-- =====================================================================
-- 0028 — Commentaires : resserrement des droits (16/12/2026)
-- Appliquée APRÈS le déploiement du code de 0027 (l'ancien code lisait
-- la colonne `motif` en anon).
--
-- Failles corrigées (constatées pendant l'audit des commentaires) :
--  · l'adresse IP des auteurs était stockée EN CLAIR dans empreinte_ip ;
--  · anon et authenticated avaient SELECT/INSERT/UPDATE sur TOUTES les
--    colonnes : la colonne empreinte_ip d'un commentaire publié était
--    lisible par n'importe qui via l'API REST de Supabase ;
--  · la table était diffusée en « temps réel » sans usage par le site.
--
-- Après 0028 :
--  · lecture publique limitée aux colonnes utiles à l'affichage ;
--  · aucune écriture directe : tout passe par les fonctions contrôlées
--    (dépôt, modération, modification, suppression, bannissement) ;
--  · plus aucune adresse IP en clair en base.
-- =====================================================================

-- 1. Adresses IP en clair effacées (les nouvelles empreintes sont des HMAC)
UPDATE public.commentaires
   SET empreinte_ip = NULL
 WHERE empreinte_ip IS NOT NULL AND empreinte_ip !~ '^[0-9a-f]{64}$';

-- 2. Droits de table remplacés par des droits de colonnes
REVOKE ALL ON public.commentaires FROM anon, authenticated;
-- Affichage public (la RLS limite toujours les LIGNES aux commentaires approuvés)
GRANT SELECT (id, article_id, parent_id, auteur_id, auteur_nom, contenu, statut, cree_le)
  ON public.commentaires TO anon, authenticated;
-- Rédaction connectée : informations de modération (RLS : modérateurs / auteur)
GRANT SELECT (motif, signalements, modifie_le, modifie_par, contenu_original)
  ON public.commentaires TO authenticated;
-- empreinte_ip : AUCUN accès applicatif (serveur et fonctions seulement)

-- 3. Plus de diffusion « temps réel » (inutilisée par le site)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication_tables
              WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'commentaires') THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.commentaires;
  END IF;
END $$;
