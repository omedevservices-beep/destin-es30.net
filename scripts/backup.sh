#!/usr/bin/env bash
# =====================================================================
# backup.sh — sauvegarde quotidienne (spec F-22 / plan §9) :
#   · pg_dump format custom (no-owner) des schémas public + auth
#     (+ storage si présent) → $BACKUP_DIR/destinees30-<stamp>.dump
#   · médias locaux répliqués (MEDIA_LOCAL_DIR → media-<stamp>/)
#   · bucket Supabase « medias » exporté si variables présentes
#     (media-bucket-<stamp>/) — restauration par restore.sh
#   · rétention :30 jours
# Sortie : chemin du fichier dump (dernière ligne).
# =====================================================================
set -euo pipefail

DB_URL="${DATABASE_URL:-postgres://postgres@127.0.0.1:5433/destinees30}"
BACKUP_DIR="${BACKUP_DIR:-backups}"
RETENTION_JOURS="${BACKUP_RETENTION_JOURS:-30}"

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/destinees30-$STAMP.dump"

# Schémas : public (données applicatives) + auth (comptes GoTrue/locaux).
# storage (objets Supabase Storage) ajouté s'il existe sur la cible.
SCHEMAS=(-n public -n auth)
if psql "$DB_URL" -tAc "SELECT 1 FROM pg_namespace WHERE nspname = 'storage'" | grep -q 1; then
  SCHEMAS+=(-n storage)
fi

# --no-privileges est INTERDIT ici : il supprimerait les GRANT/REVOKE au
# moment de la restauration (anon perdrait SELECT sur les articles et les
# fonctions SECURITY DEFINER révoquées redeviendraient exécutables).
# --no-owner suffit (restauration sous le rôle courant).
pg_dump --dbname="$DB_URL" --format=custom --no-owner \
  "${SCHEMAS[@]}" --file="$OUT"

# Médias locaux (storage filesystem) : toute erreur de copie échoue.
if [ -n "${MEDIA_LOCAL_DIR:-}" ] && [ -d "$MEDIA_LOCAL_DIR" ]; then
  cp -r "$MEDIA_LOCAL_DIR" "$BACKUP_DIR/media-$STAMP"
fi

# Bucket Supabase « medias » (prod) : export récursif si configuré.
# Un échec d'export ÉCHOUE la sauvegarde (set -e) : jamais de dump sans
# ses médias annoncé comme réussi.
if [ -n "${NEXT_PUBLIC_SUPABASE_URL:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
  node "$(dirname "$0")/backup-medias.mjs" export "$BACKUP_DIR/media-bucket-$STAMP"
fi

# Rétention
find "$BACKUP_DIR" -maxdepth 1 -name "destinees30-*.dump" -mtime "+$RETENTION_JOURS" -delete 2>/dev/null || true
find "$BACKUP_DIR" -maxdepth 1 -type d -name 'media-*' -mtime +"$RETENTION_JOURS" -exec rm -rf {} + 2>/dev/null || true

echo "$OUT"
