-- =====================================================================
-- 0015 — Grants des objets0014 (créés APRÈS le blanket GRANT de0004)
-- et accès service_role à auth.users (mode d'authentification local :
-- comptes_locaux, inscription lecteur).
-- Aucun accès public : comptes_locaux / reinitialisations restent
-- service_role seul (REVOKE posé en0014).
-- =====================================================================

GRANT ALL ON public.comptes_locaux TO service_role;
GRANT ALL ON public.reinitialisations TO service_role;
GRANT SELECT ON public.comptes_locaux TO service_role;

-- auth.users : lecture/écriture limitée au service (jamais anon)
GRANT SELECT, INSERT, UPDATE ON auth.users TO service_role;
REVOKE ALL ON auth.users FROM anon;
