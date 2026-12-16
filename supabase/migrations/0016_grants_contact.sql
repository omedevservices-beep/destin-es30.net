-- =====================================================================
-- 0016 — Correction du grant de contact : le REVOKE ALL de0014 (fin de
-- fichier) avait anéanti l'INSERT accordé juste au-dessus pour anon.
-- Le honeypot et la validation passent par INSERT anonyme.
-- =====================================================================

GRANT INSERT ON public.messages_contact TO anon, authenticated;
GRANT SELECT ON public.messages_contact TO authenticated;
