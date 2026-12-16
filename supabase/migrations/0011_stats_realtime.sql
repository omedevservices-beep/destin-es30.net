-- =====================================================================
-- 0011 — Module7 : grant des statistiques (la direction) + Realtime
--        (tableau de bord) sur commentaires et push_envois.
-- =====================================================================

-- stats_tableau_bord : la fonction vérifie est_direction() elle-même ;
-- elle doit simplement être exécutable par les connectés (RLS en plus).
GRANT EXECUTE ON FUNCTION public.stats_tableau_bord() TO authenticated;

-- Realtime (Supabase) : publication disponible uniquement en prod
-- Supabase — en local, le bloc est silencieusement ignoré.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'commentaires'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.commentaires;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM pg_publication_tables
       WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'push_envois'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.push_envois;
    END IF;
  END IF;
END
$$;
