-- =====================================================================
-- 0008 — Grants de lecture pour preuves RLS « ligne zéro ».
--   · anon peut INTERROGER audit_logs et push_envois, mais aucune
--     politique SELECT ne couvre anon → la RLS renvoie 0 ligne
--     (preuve forte : ce n'est pas un refus de table, c'est la RLS).
-- =====================================================================

GRANT SELECT ON public.audit_logs TO anon;
GRANT SELECT ON public.push_envois TO anon;
