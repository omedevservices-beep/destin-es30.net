-- =====================================================================
-- 0025 — Confidentialité des coordonnées personnelles + messagerie
-- (durcissement du 16/12/2026, demandé par la direction)
--
--  1. settings : la lecture publique (anon / lecteur) ne voit plus les
--     coordonnées personnelles du directeur (dg_telephone, dg_email) ni
--     aucune clé préfixée « prive. ». La direction générale les voit
--     toujours. La route /api/settings lit en anon : elle est filtrée
--     automatiquement.
--  2. messages_contact : la direction peut marquer un message « lu »
--     (boîte de réception de l'espace rédaction). Seule la colonne `lu`
--     est modifiable ; le contenu d'un message reste intouchable.
-- Migration additive : aucune donnée supprimée.
-- =====================================================================

-- 1. Lecture des réglages : clés personnelles réservées à la direction générale
DROP POLICY IF EXISTS settings_select ON public.settings;
CREATE POLICY settings_select ON public.settings
  FOR SELECT
  USING (
    (cle NOT IN ('dg_telephone', 'dg_email') AND cle NOT LIKE 'prive.%')
    OR public.est_directeur()
  );

-- 2. Messagerie : marquage « lu » par la direction (DG + rédacteur en chef)
DROP POLICY IF EXISTS messages_contact_update ON public.messages_contact;
CREATE POLICY messages_contact_update ON public.messages_contact
  FOR UPDATE TO authenticated
  USING (public.est_direction())
  WITH CHECK (public.est_direction());

-- Droit de colonne : seule `lu` peut changer (nom, e-mail, message figés)
REVOKE UPDATE ON public.messages_contact FROM anon, authenticated;
GRANT UPDATE (lu) ON public.messages_contact TO authenticated;
