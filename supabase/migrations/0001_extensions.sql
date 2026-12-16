-- =====================================================================
-- DESTINÉES30.NET — migration0001 : extensions
-- Compatibles Supabase (exécutées telles quelles) et PostgreSQL local.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;  -- gen_random_uuid() / hachage empreintes
CREATE EXTENSION IF NOT EXISTS pg_trgm;   -- recherche plein texte complémentaire
