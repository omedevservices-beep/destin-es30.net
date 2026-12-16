-- =====================================================================
-- DESTINÉES30.NET — migration0006 : seed
-- Les14 rubriques de l'article2 du cahier de décharge (§2.2).
-- Aucune information du média n'est inventée : seules les données
-- présentes dans le cahier sont insérées ; le reste est « à compléter ».
-- =====================================================================

INSERT INTO public.rubriques (slug, nom, ordre) VALUES
  ('national',         'Actualité nationale',          1),
  ('international',    'Actualité internationale',     2),
  ('politique',        'Politique',                    3),
  ('economie',         'Économie',                     4),
  ('societe',          'Société',                      5),
  ('education',        'Éducation',                    6),
  ('sante',            'Santé',                        7),
  ('sport',            'Sport',                        8),
  ('environnement',    'Environnement',                9),
  ('agriculture',      'Agriculture',                 10),
  ('justice',          'Justice',                     11),
  ('droits-humains',   'Droits humains',              12),
  ('developpement',    'Initiatives de développement',13),
  ('culture',          'Culture',                     14)
ON CONFLICT (slug) DO NOTHING;

-- Réglages du site — uniquement des valeurs issues du cahier.
-- Les champs sans information sont marqués « à compléter ».
INSERT INTO public.settings (cle, valeur) VALUES
  ('nom_media',        '"DESTINÉES30.NET"'),
  ('nature_media',     '"médias d''informations générales en ligne — presse écrite numérique"'),
  ('dg_nom',           '"MAKWALA MULEFU Déogratias"'),
  ('dg_telephone',     '"à compléter"'),
  ('dg_email',         '"à compléter"'),
  ('siege',            '"Bandundu, province du Kwilu, République démocratique du Congo"'),
  ('site_url',         '"destinees30.net"'),
  ('contact_email',    '"à compléter"'),
  ('contact_whatsapp', '"à compléter"'),
  ('hebergeur',        '"à compléter"'),
  ('redaction_equipe', '"à compléter"'),
  ('newsletter_active','false'),
  ('cahier_version',   '"v1.0"'),
  ('cahier_date_effet','"2026-12-13"')
ON CONFLICT (cle) DO NOTHING;
