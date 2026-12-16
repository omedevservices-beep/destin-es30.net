-- =====================================================================
-- DESTINÉES30.NET — migration 0021 : menu principal à 35 rubriques
-- Liste et ordre demandés par la rédaction (même menu que le site de
-- référence). Les rubriques existantes gardent leur slug (liens et
-- articles intacts) ; seuls certains libellés changent :
--   national → « National », international → « Monde »,
--   developpement → « Développement ».
-- « Droits humains » ne fait pas partie de la liste : elle est masquée
-- du menu (actif = false), sans suppression ni perte d'articles.
-- =====================================================================

-- « ordre » est UNIQUE : on libère d'abord la plage 1..35.
UPDATE public.rubriques SET ordre = ordre + 1000;

INSERT INTO public.rubriques (slug, nom, ordre, actif) VALUES
  ('actualite',          'Actualité',           1, true),
  ('analyse',            'Analyse',             2, true),
  ('securite',           'Sécurité',            3, true),
  ('politique',          'Politique',           4, true),
  ('education',          'Éducation',           5, true),
  ('environnement',      'Environnement',       6, true),
  ('provinces',          'Provinces',           7, true),
  ('national',           'National',            8, true),
  ('sante',              'Santé',               9, true),
  ('finances',           'Finances',           10, true),
  ('budget',             'Budget',             11, true),
  ('enquete',            'Enquête',            12, true),
  ('transport',          'Transport',          13, true),
  ('sport',              'Sport',              14, true),
  ('mines',              'Mines',              15, true),
  ('medias',             'Médias',             16, true),
  ('societe',            'Société',            17, true),
  ('justice',            'Justice',            18, true),
  ('energie',            'Énergie',            19, true),
  ('agriculture',        'Agriculture',        20, true),
  ('genre',              'Genre',              21, true),
  ('defense',            'Défense',            22, true),
  ('social',             'Social',             23, true),
  ('diplomatie',         'Diplomatie',         24, true),
  ('infrastructures',    'Infrastructures',    25, true),
  ('afrique',            'Afrique',            26, true),
  ('international',      'Monde',              27, true),
  ('economie',           'Économie',           28, true),
  ('entrepreneuriat',    'Entrepreneuriat',    29, true),
  ('religion',           'Religion',           30, true),
  ('action-humanitaire', 'Action humanitaire', 31, true),
  ('science',            'Science',            32, true),
  ('communication',      'Communication',      33, true),
  ('developpement',      'Développement',      34, true),
  ('culture',            'Culture',            35, true)
ON CONFLICT (slug) DO UPDATE
  SET nom = EXCLUDED.nom, ordre = EXCLUDED.ordre, actif = true, modifie_le = now();

-- Rubriques hors liste (ex. « Droits humains ») : masquées, placées après.
UPDATE public.rubriques r
   SET actif = false,
       ordre = 35 + sub.rang,
       modifie_le = now()
  FROM (SELECT id, row_number() OVER (ORDER BY ordre) AS rang
          FROM public.rubriques WHERE ordre > 1000) sub
 WHERE r.id = sub.id;
