-- =====================================================================
-- DESTINÉES30.NET — migration0003 : index (performance + recherche)
-- =====================================================================

-- Articles -----------------------------------------------------------
CREATE INDEX articles_recherche_gin ON public.articles USING GIN (recherche);
CREATE INDEX articles_rubrique_publie_idx ON public.articles (rubrique_id, statut, publie_le DESC);
CREATE INDEX articles_publie_idx ON public.articles (publie_le DESC, id DESC) WHERE statut = 'publie'; -- prédicat immuable
CREATE INDEX articles_auteur_statut_idx ON public.articles (auteur_id, statut);
CREATE INDEX articles_statut_programmation_idx ON public.articles (statut, publie_le) WHERE statut = 'publie';
CREATE INDEX articles_type_idx ON public.articles (type) WHERE statut = 'publie';

-- Révisions ----------------------------------------------------------
CREATE INDEX article_revisions_article_idx ON public.article_revisions (article_id, version DESC);

-- Mots-clés ----------------------------------------------------------
CREATE INDEX articles_mots_cles_cle_idx ON public.articles_mots_cles (mot_cle_id);

-- Commentaires -------------------------------------------------------
CREATE INDEX commentaires_article_publie_idx ON public.commentaires (article_id, cree_le DESC) WHERE statut = 'approuve';
CREATE INDEX commentaires_statut_idx ON public.commentaires (statut, cree_le DESC);
CREATE INDEX commentaires_empreinte_idx ON public.commentaires (empreinte_ip, cree_le DESC); -- anti-flood
CREATE INDEX commentaires_parent_idx ON public.commentaires (parent_id);
CREATE INDEX commentaires_auteur_idx ON public.commentaires (auteur_id);

-- Push ---------------------------------------------------------------
CREATE INDEX push_subscriptions_rubriques_gin ON public.push_subscriptions USING GIN (rubriques);
CREATE INDEX push_subscriptions_user_idx ON public.push_subscriptions (user_id);
CREATE INDEX push_subscriptions_actif_idx ON public.push_subscriptions (actif) WHERE actif;
CREATE INDEX push_envois_statut_idx ON public.push_envois (statut) WHERE statut = 'en_attente';
CREATE INDEX push_envois_article_idx ON public.push_envois (article_id);
CREATE INDEX push_envois_dest_sub_idx ON public.push_envois_destinataires (subscription_id);

-- Droit de réponse ---------------------------------------------------
CREATE INDEX droit_statut_idx ON public.demandes_droit_reponse (statut, cree_le DESC);

-- Audit --------------------------------------------------------------
CREATE INDEX audit_cree_idx ON public.audit_logs (cree_le DESC);
CREATE INDEX audit_acteur_idx ON public.audit_logs (acteur_id, cree_le DESC);
CREATE INDEX audit_cible_idx ON public.audit_logs (cible_type, cible_id);
CREATE INDEX audit_action_idx ON public.audit_logs (action, cree_le DESC);

-- Newsletter ---------------------------------------------------------
CREATE INDEX newsletter_statut_idx ON public.newsletter_abonnes (statut);

-- Médias -------------------------------------------------------------
CREATE INDEX medias_auteur_idx ON public.medias (auteur_id);
CREATE INDEX medias_cree_idx ON public.medias (cree_le DESC);

-- Sous-rubriques -----------------------------------------------------
CREATE INDEX sous_rubriques_rubrique_idx ON public.sous_rubriques (rubrique_id, ordre);
