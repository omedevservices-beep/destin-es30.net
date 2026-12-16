-- Métadonnées d'accessibilité pour l'image à la une de l'article.
-- Nullable pour préserver les contenus existants ; l'éditeur demandera un texte alt pour les nouvelles images.
ALTER TABLE public.articles
  ADD COLUMN IF NOT EXISTS image_alt text;
