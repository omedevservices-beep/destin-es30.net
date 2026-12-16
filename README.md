# DESTINÉES30.NET — site complet (frontend + backend)

**Périmètre livré** : le site public, le back-office et l'API complets dans un seul
projet Next.js — pages réellement branchées sur PostgreSQL (aucune donnée fictive,
aucun bouton sans action), RLS appliquée, workflow éditorial, commentaires modérés,
notifications Web Push (Service Worker + manifeste), droit de réponse, audit
immuable, sauvegarde/restauration testées.

| | |
|---|---|
| Framework | **Next.js 16.5.1** (App Router, React19, TypeScript strict) |
| Base de données | **PostgreSQL17** + **RLS réellement appliquée** (rôles `anon` / `authenticated` / `service_role`) |
| Style | **Tailwind CSS** — design fidèle à la maquette (rouge `#d00f20`, bleu `#0d2f8f`) |
| Tests | **173 tests Vitest** + **20 tests Playwright E2E** (dernier passage complet : tous verts) |

---

##1. Démarrage

```bash
npm install
cp .env.example .env        # puis renseigner (voir §3)

# cluster PostgreSQL local (port5433, sans mot de passe)
npm run db:local

# bootstrap auth + migrations0001…0019 sur la base cible
DATABASE_URL=postgres://postgres@127.0.0.1:5433/destinees30 npm run db:migrate

npm run dev                 # http://localhost:3000
```

> Le **build de production passe aussi sans `.env`** (repli gracieux :
> chrome public à listes vides, flux RSS/sitemap vides, état « premiers
> articles » sur l'accueil) — avec `.env` renseigné, les mêmes pages
> affichent les données réelles de la base.

### Scripts npm

| Commande | Rôle |
|---|---|
| `npm run dev` / `build` / `start` | serveur Next |
| `npm run typecheck` | `tsc --noEmit` (0 erreur) |
| `npm run lint` | ESLint (0 erreur) |
| `npm test` | suite Vitest (173 tests : unit + intégration + RLS + API + push + privilèges + sauvegarde) |
| `npm run test:e2e` | Playwright E2E (20 tests : écrans, PWA, admin, lecteur, restauration + privilèges) |
| `npm run db:local` | cluster PG local (`scripts/dev-pg.sh`) |
| `npm run db:migrate` | migrations + bootstrap auth (`scripts/migrate.mjs`) |
| `npm run backup` / `npm run restore` | sauvegarde / restauration (§7) |

---

##2. Structure

```
src/
├── app/                      # pages App Router (19 écrans)
│   ├── page.tsx              # accueil (une, ticker, rubriques, derniers articles)
│   ├── article/[slug]/       # article + commentaires réels
│   ├── rubrique/[slug]/      # page rubrique (pagination serveur)
│   ├── recherche/            # recherche plein texte (API réelle)
│   ├── connexion/            # lecteur : connexion / inscription / mot de passe oublié
│   ├── contact/              # formulaire → POST /api/contact (réel)
│   ├── droit-de-reponse/     # formulaire → POST /api/droit-de-reponse (réel)
│   ├── a-propos|charte|mentions-legales/
│   ├── rss.xml|sitemap.ts|robots.txt   # générés depuis la base
│   └── admin/                # back-office (connexion locale réelle)
│       ├── page.tsx          # tableau de bord (stats réelles)
│       ├── articles/         # liste + création + éditeur (workflow complet)
│       ├── commentaires/     # modération (approuver / refuser / masquer)
│       ├── push/             # envoi de notifications + abonnés + historique
│       ├── utilisateurs/     # comptes (direction) + invitations
│       ├── audit/            # journal d'audit immuable
│       └── connexion/        # accès rédaction
├── components/               # Header, Ticker, Slider, FormDemo, PushBanner, ArticleComments…
├── lib/
│   ├── server/               # db (RLS), jwt, auth locale, zod, http, rate-limit, push, contenu
│   ├── store.ts / client-api.ts / types.ts
│   └── data.ts               # supprimé : plus aucune donnée fictive
public/sw.js                  # Service Worker (push + notificationclick)
supabase/
├── migrations/0001…0019.sql  # schéma, RLS, RPC, triggers, seed — JAMAIS réécrites
└── bootstrap-auth-local.sql  # rôles + schéma auth (local)
scripts/                      # dev-pg, migrate, backup, restore, backup-medias, prep-e2e
tests/                        # rls/ api/ push/ e2e/ (fixtures partagées)
.github/workflows/backup.yml  # sauvegarde quotidienne chiffrée + alerte d'échec
```

---

##3. Variables d'environnement (`.env.example`)

| Variable | Secrète ? | Rôle |
|---|---|---|
| `DATABASE_URL` | ✓ | chaîne PostgreSQL (Supabase pooler ou local) |
| `AUTH_MODE` | non | `local` (comptes + scrypt dans la base) \| `goTrue` (Supabase Auth) — défaut : `goTrue` si `NEXT_PUBLIC_SUPABASE_URL` contient `supabase.co`, sinon `local` |
| `SUPABASE_JWT_SECRET` | ✓ | secret partagé des JWT (**HS256**) — RLS `auth.uid()` |
| `SUPABASE_JWT_JWKS_URL` | non | URL JWKS → mode clés asymétriques (prime sur le secret) |
| `SUPABASE_SERVICE_ROLE_KEY` | ✓ **serveur** | opérations système, storage |
| `VAPID_PRIVATE_KEY` / `VAPID_SUBJECT` | ✓ **serveur** | envoi Web Push réel |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY` | non | clé publique VAPID |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | non | client Supabase |
| `NEXT_PUBLIC_SITE_URL` | non | base des liens (RSS, sitemap, push) |
| `PUSH_SEND_MODE` | non | `mock` (tests) \| `web-push` (réel) |
| `CRON_SECRET` / `REVALIDATE_SECRET` | ✓ | headers `x-cron-secret` / `x-revalidate-secret` |
| `BACKUP_DIR` / `MEDIA_LOCAL_DIR` | non | dossier des dumps / médias locaux |
| `SENTRY_DSN` | ✓ | monitoring (optionnel) |

Aucun secret en dur ; jamais de préfixe `NEXT_PUBLIC_` sur un secret.

---

##4. Authentification

- **Mode `local`** (défaut hors Supabase) : comptes dans `comptes_locaux`
  (scrypt), JWT HS25624 h signés par le serveur — **connexion, inscription
  lecteur, mot de passe oublié → réinitialisation** réels.
  Un compte inactif ou banni est refusé (403).
- **Mode `goTrue`** : même surface d'API, vérification GoTrue (`clesGoTrue()`).
  Flux conforme à la **documentation Supabase Auth** (revue v2, point5) :
  réinitialisation = `POST /auth/v1/verify` avec **`token_hash`** (lien
  e-mail) **ou `email` + `code`** (OTP6 chiffres), puis mise à jour du
  mot de passe par **`PUT /auth/v1/user`** (jamais PATCH). Testé contre
  un mock du contrat HTTP (`tests/auth/goTrue-ecriture.test.ts`).
- **Profil lecteur créé même avec confirmation e-mail** (revue v2,
  point6) : trigger `profiles_depuis_inscription` sur `auth.users`
  (migration `0019`) pose le profil `lecteur` à la création du compte,
  avant toute confirmation ; `accepter_invitation` **promeut** alors le
  profil auto-créé au rôle invité. Test inscription → confirmation →
  connexion inclus.
- **JWT en base** : `SUPABASE_JWT_SECRET` partagé avec les revendications
  `sub` + `role=authenticated` que la RLS lit via `auth.uid()`.
- **Matrice des rôles (§3.3 du cahier)** : `directeur_general`,
  `redacteur_en_chef`, `journaliste`, `moderateur`, `lecteur`.
  **Le rôle « invité » n'existe pas** : l'invitation crée le profil avec le
  rôle demandé (jeton72 h, `POST /api/users/inviter` → `POST /api/invitations/accepter`).
- Le back-office exige une session vérifiée côté serveur (`/api/auth/session`)
  ; chaque route API re-vérifie les droits (le filtre de navigation n'est
  qu'une ergonomie).

---

##5. API (42 routes — validation Zod + quotas `rate_limits`)

### Public
`GET /api/articles` (publiés, pagination, filtre rubrique) · `GET /api/articles/[slug]` ·
`POST /api/articles/[slug]/vue` · `GET /api/recherche` · `GET /api/rubriques` ·
`GET /api/sous-rubriques` · `GET /api/mots-cles` ·
`GET /api/comments?article=` (approuvés) · `POST /api/comments` (**lecteur connecté
seulement**, le nom vient du profil) · `POST /api/comments/[id]/signaler` ·
`POST /api/push/subscribe|unsubscribe` · `GET /api/push/clic` ·
`POST /api/droit-de-reponse` · `POST /api/newsletter/subscribe|confirm|unsubscribe` ·
`GET /api/settings` · `/rss.xml` `/sitemap.xml` `/robots.txt` (depuis la base).

### Authentifiées (Bearer)
| Route | Accès |
|---|---|
| `POST/PATCH/DELETE /api/articles…` + `POST …/workflow` (`soumettre` `renvoyer` `programmer` `publier` `retirer` `rectifier` `supprimer`) | rédaction — droits portés par les RPC |
| `GET /api/comments?statut=` | **modérateur+** : liste globale de modération |
| `PATCH /api/comments/[id]` | `approuver` \| `refuser`+motif≥3 \| `masquer`+motif≥3 |
| `POST /api/comments/[id]/bannir` | modérateur+ : bannit l'auteur (motif≥3) |
| `GET /api/users` · `PATCH /api/users/[id]` (`desactiver`/`reactiver`/`debannir`) | **direction** |
| `POST /api/users/inviter` | **DG seul** → `{jeton}` (72 h) |
| `POST /api/auth/connexion|inscription|oubli|reinitialiser` · `GET /api/auth/session` | authentification locale |
| `GET /api/push/envois` · `POST /api/push/envoyer` | **direction** : historique + abonnés (sans secrets) / envoi manuel en file |
| `GET /api/droit-de-reponse` · `PATCH …` | direction : traitement des demandes |
| `PUT /api/settings` · `GET /api/audit` · `GET /api/stats` | direction |
| `POST/PATCH/DELETE /api/rubriques|sous-rubriques|mots-cles…` | taxonomie (matrice §3.3) |

### Secrets (headers)
`/api/cron/publier` · `/api/cron/push` (`traiter`|`hygiene`) · `/api/cron/backup`
(**501** — aucun `pg_dump` depuis l'API) · `/api/revalidate`.

### Codes d'erreur (convention)
`DROIT`/42501→403 · `VALIDATION`/22023→400 · `CONFLIT`/55000→409 ·
quota→429 · `23514`→409 · RLS violée→403.

---

##6. Workflow éditorial, commentaires, push, droit de réponse

```
brouillon ──soumettre──▶ en_relecture ──publier──▶ publie ──retirer──▶ retire
    ▲                        │                        │
    └──────renvoyer──────────┘                  rectifier (révision archivée)
                       programmer(date) → /api/cron/publier
```

- **Suppression d'article publié impossible en base** (trigger `0012` :
  `publie_le` renseigné ou statut `publie`/`retire` → `55000`), workflow
  `supprimer` réservé aux non-publiés.
- **Commentaires** : dépôt JWT lecteur → RPC `deposer_commentaire` →
  `en_attente` si la rubrique est en pré-modération, sinon `approuve`
  (le trigger impose le statut, jamais le client). Modération : actions
  `approuver` / `refuser` / `masquer` (motif≥3), bannissement de l'auteur
  avec motif, levée par la direction.
- **Push** : `INSERT push_envois` (une ligne par publication — anti-doublon
  `message_id`), file traitée avec **réservation commitée PAR COUPLE
  avant l'envoi** (revue v2, point2) : chaque couple (envoi, abonné)
  est INSERTé en `reserve` et **validé (commit) AVANT** web-push, hors
  transaction — une panne en cours de lot n'efface plus les couples
  déjà servis, et une réservation existante n'est **jamais renvoyée
  automatiquement**. Même logique dans l'Edge Function
  `push-notifier` (réservation → fréquence → envoi → validation).
  Fréquence ≤1/h sauf « Urgent », purge endpoints morts (410/404),
  `PUSH_SEND_MODE=mock` en tests. **Déclencheur unique** : appel
  applicatif après INSERT — **aucun trigger PostgreSQL sur
  `push_envois`** (asserté en test). Service Worker `public/sw.js`
  (`push` + `notificationclick`) : au clic, l'**article s'ouvre même
  si un onglet du site est déjà ouvert** (`WindowClient.navigate`,
  repli `postMessage` → `window.location.assign`, sinon
  `openWindow`) + `app/manifest.ts` (PWA installable,
  `start_url:"/"`).
- **Droit de réponse** : formulaire public → `recue` + quota3/h + honeypot ;
  traitement direction (`en_cours` `traitee` `publiee` `rejettee`), le refus
  exige un motif.

---

##7. Sauvegarde & restauration

```bash
npm run backup     # pg_dump custom des schémas public + auth (+ storage si présent)
                   # + réplique des médias locaux + export bucket si configuré
npm run restore -- backups/destinees30-….dump postgres://…/ma_base
```

- **`pg_dump -n public -n auth`** (+ `-n storage` si le schéma existe) :
  les **comptes d'authentification** (`auth.users`, `comptes_locaux`)
  voyagent avec les données applicatives. **Jamais d'option qui
  supprime les privilèges** (revue v2, point1) : les GRANT/REVOKE
  (anon lit les articles, REVOKE des fonctions) **survivent à la
  restauration** ; `restore.sh` exécute d'abord le bootstrap des rôles
  (`anon`/`authenticated`/`service_role`) sur base neuve.
- **Échec = échec** (revue v2, point4) : si l'export du bucket échoue,
  `backup.sh` **sort en erreur** — jamais de dump « réussi » sans ses
  médias. La liste du bucket est **paginée** (au-delà de1000 objets,
  l'API Storage tronquait tout en silence) — test1050 objets.
- **Workflow quotidien** (`.github/workflows/backup.yml`, revue v2,
  point3) : `actions/setup-node` + **`npm ci`**, **contrôle
  pg_dump ↔ version du serveur Supabase** (échec si client plus
  ancien), mêmes schémas, export bucket `medias` en
  **`continue-on-error`** (un échec médias **ne perd pas le dump** :
  téléversement conditionné sur `STAMP`), **stockage EXTERNE S3**
  compatible (R2/B2/Wasabi/AWS — **hors du projet Supabase**),
  artefact GitHub rétention30 j, **étape dédiée qui remet le job en
  éCHEC** si les médias ont échoué, puis alerte `if: failure()`
  (webhook Slack optionnel).
  **Exécution locale des étapes** : `bash scripts/verifier-workflow.sh`
  (harnais = mêmes commandes que le runner) — voir §8.
- `POST /api/cron/backup` → **501** : jamais de `pg_dump` depuis l'application.
- **Tests réels** : `tests/e2e/restauration.spec.ts` exécute
  *sauvegarde → destruction (`DROP SCHEMA public`) → restauration →
  assertions identiques*, **avec un compte d'authentification**
  (`auth.users` + `comptes_locaux`) vérifié avant/après, plus les
  médias, **plus la comparaison des privilèges avant/après** (droits
  anon/authenticated, schéma `storage` simulé) — le test échouait avec
  l'ancien `--no-privileges`.

---

##8. Tests & contrôles (sorties réelles du dernier passage)

| Contrôle | Résultat |
|---|---|
| `npm run typecheck` | **0 erreur** |
| `npm run lint` | **0 erreur** (1 avertissement : police custom hors `_document`, connu) |
| `npm test` | **173/173** (26 fichiers) |
| `npm run test:e2e` | **20/20** (accueil, parcours publication, restauration + privilèges, écrans, PWA, admin, lecteur) |
| `npm run build` | **OK** —54 pages générées |
| `bash scripts/verifier-workflow.sh` | **exit1 attendu** : dump produit + téléversé, export médias en échec simulé → job en échec (sortie complète dans le rapport de revue) |

| Suite | Contenu |
|---|---|
| `tests/rls/` | visiteur ne lit ni brouillons ni audit ; journaliste limité à ses brouillons ; `audit_logs` immuable ; commentaires non approuvés invisibles |
| `tests/api/` | articles, workflow, médias, commentaires + modération, auth locale (connexion/oubli/réinitialisation/inscription), comptes + bannissement, contact, push (envoi, abonnés, fréquence), taxonomie, settings/audit/stats, JWT |
| `tests/push/` | logique pure + **réservation commitée par couple** (panne en cours de lot, réservation existante jamais renvoyée, aucun trigger DB) |
| `tests/privileges/` | **revue des droits de TOUTES les fonctions SECURITY DEFINER** : listes blanches anon(14)/authenticated(33), aucune exécution PUBLIC, `service_role` complet |
| `tests/backup/` | pagination médias (1050 objets), `backup.sh` échoue si l'export échoue, **statique du workflow** (setup-node, npm ci, version pg_dump, continue-on-error, S3 externe) |
| `tests/auth/` | **flux GoTrue documentés** (verify token_hash ou e-mail+code, PUT /user) + **inscription avec confirmation e-mail** → profil → connexion |
| `tests/sw/` | **clic notification → article ouvert même avec onglet déjà ouvert** (vm du service worker) |
| `tests/e2e/` | écrans publics + PWA (manifest/SW) + flux admin local + lecteur + **restauration base & médias & comptes & privilèges** |

**Stratégie** : les tests lancent les **vraies migrations** sur PostgreSQL
local, puis rejouent `SET LOCAL ROLE` + `request.jwt.claim.sub` — la RLS
s'applique comme en production ; les routes sont appelées avec de vrais JWT.

---

##8 bis. Préproduction (obligatoire avant toute mise en ligne)

Copie séparée du site, **données fictives uniquement**, sans aucune clé de
production (le script refuse de travailler s'il en trouve une).

| Élément | Préproduction |
|---|---|
| Code | `../destinees30-preprod` (git worktree sur un commit précis, jamais poussé) |
| Base | PostgreSQL 17 dans WSL, `127.0.0.1:5434`, base `destinees30_preprod`, mot de passe |
| Site | `http://127.0.0.1:3200`, connexion par comptes locaux (`AUTH_MODE=local`) |
| Comptes fictifs | `direction@`, `redaction@`, `journaliste@`, `moderation@`, `lecteur@preprod.invalid` (mot de passe : `PREPROD_MOT_DE_PASSE` du `.env` de la copie) |

Déroulé d'un changement :

```bash
git switch developpement                      # le travail se fait sur cette branche
node scripts/preprod/preprod.mjs installer    # une seule fois
node scripts/preprod/preprod.mjs construire developpement
node scripts/preprod/preprod.mjs base         # base fictive neuve, toutes les migrations
node scripts/preprod/preprod.mjs demarrer     # site sur :3200
node scripts/preprod/recette.mjs              # recette complète (pages, API, commentaires, notifications…)
bash scripts/preprod/pg-wsl.sh tests          # (WSL) base jetable :5433 pour la suite vitest
npx vitest run                                # suite complète (212 tests)
```

Mise en ligne seulement si tout est vert : fusion dans `main`, migrations
compatibles appliquées avant le déploiement, `git push` (déploiement
automatique Render), puis contrôles en ligne.

##9. Production (Supabase) — pas à pas

1. Exécuter `supabase/migrations/0001…0019.sql` dans l'ordre (SQL Editor ou
   CLI) — le bootstrap auth Supabase remplace `bootstrap-auth-local.sql`
   (la colonne `raw_user_meta_data` doit exister sur `auth.users`,
   conforme à GoTrue hébergé).
2. Renseigner les variables (§3) ; `PUSH_SEND_MODE=web-push` ;
   vérifier le **type de clés JWT** du projet (`SUPABASE_JWT_SECRET` HS256
   ou `SUPABASE_JWT_JWKS_URL`) — procédure `npx supabase projects api-keys`.
3. Déployer `supabase/functions/push-notifier` (Deno) + cron
   `publier_programmes()`, hygiène push, backup (secrets `x-cron-secret`).
4. Configurer GitHub : secrets `DATABASE_URL`, `BACKUP_AGE_PUBKEY`,
   `NEXT_PUBLIC_SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
   **`S3_ENDPOINT_URL`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`,
   `S3_SECRET_ACCESS_KEY`** (stockage externe R2/B2/Wasabi/AWS —
   volontairement **hors du projet Supabase**), optionnels
   `S3_REGION` et `SLACK_WEBHOOK_URL`.
5. Déployer le frontend (Vercel ou autre) ; la session est rafraîchie par
   le proxy Next, `/admin` et les routes staff sont protégés côté serveur.
6. **Patch de sécurité Next.js** : sortie annoncée le **15/12/2026**
   (ligne16.5.x). **Vérifié le14/12 : pas encore sorti** (npm `latest`
   =16.5.1, publiée le7/12 — prochaine vérification le15/12) — le jour J :
   `npm i next@latest` puis revérifier les contrôles §8.

---

##10. Points non vérifiés (déclarés explicitement)

- **Supabase réel** (projet cloud, bucket `medias`, GoTrue, Edge
  Function) : non exécuté ici — **aucun identifiant de projet de test**
  disponible. Les tests couvrent le contrat localement : schémas `auth`
  et `storage` réels/simulés sur PostgreSQL local, GoTrue derrière un
  **mock du contrat HTTP documenté** (endpoints, verbes, corps
  vérifiés) — le comportement du vrai GoTrue (SMTP, templates) reste
  **non vérifié**.
- **Edge Function `push-notifier`** : code réécrit avec la même
  réservation-commit que Node, mais **non exécuté** (Deno absent de
  l'environnement) — testée statiquement (ordre des opérations) ;
  l'exécution réelle reste **non vérifiée**.
- **GitHub Actions** : le workflow `backup.yml` est rédigé et ses
  étapes **exécutées localement** via `scripts/verifier-workflow.sh`
  (harnais : mêmes commandes, npm ci, contrôle de version, dump,
  échec médias simulé) — mais le **runner GitHub réel n'a pas tourné**
  (pas de dépôt/identifiants) ; `git init` + commit sont faits dans
  le dépôt livré. Le **chiffrement age** n'est pas exécutable localement
  (outil absent) : étape **simulée**.
- **Clic sur notification en navigateur réel** : le service worker est
  testé en vm unitaire (contexte complet) ; un test Playwright sur le
  clic natif de notification n'est pas automatisable ici — comportement
  navigateur **non vérifié** de bout en bout.
- **Patch Next.js du15/12/2026** : **non sorti** à la date de la revue
  (vérifié sur nextjs.org + npm) — à appliquer et à revérifier (§9.6).
- **Clés JWT du dashboard Supabase** : sans accès au dashboard, le type
  (HS256 vs JWKS) doit être vérifié à la mise en prod (§9.2).
- **Design** : inchangé par rapport à la maquette validée (rouge `#d00f20`,
  bleu institutionnel `#0d2f8f`, ticker, slider, badges) — seules des
  adaptations fonctionnelles ont été apportées ( formulaires branchés,
  états de session, pagination serveur ).

<!-- Déploiement : chaque envoi sur la branche main est publié automatiquement sur Render (https://destinees30.onrender.com). -->
