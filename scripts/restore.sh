#!/usr/bin/env bash
# =====================================================================
# restore.sh — restauration d'un dump pg_dump custom :
#   usage : restore.sh <fichier.dump> [url-postgres-cible]
#   défaut cible : $DATABASE_URL
# Restaure tel quel (schéma + données + GRANT/REVOKE), sans propriété.
# Les privilèges sont CONSERVÉS : --no-privileges détruirait les droits
# applicatifs (anon/authenticated) au moment du restore.
# =====================================================================
set -euo pipefail

DUMP="${1:?usage: restore.sh <fichier.dump> [url-postgres-cible]}"
TARGET="${2:-${DATABASE_URL:-postgres://postgres@127.0.0.1:5433/destinees30}}"

[ -f "$DUMP" ] || { echo "Dump introuvable: $DUMP" >&2; exit 1; }

# Les GRANT du dump référencent les rôles applicatifs (anon,
# authenticated, service_role) : bootstrap préalable sur base neuve.
if ! psql "$TARGET" -tAc "SELECT 1 FROM pg_roles WHERE rolname = 'anon'" | grep -q 1; then
  echo "Rôles applicatifs absents → bootstrap-auth-local.sql sur $TARGET"
  psql -v ON_ERROR_STOP=1 --dbname="$TARGET" \
    -f "$(dirname "$0")/../supabase/bootstrap-auth-local.sql"
fi

pg_restore --dbname="$TARGET" --clean --if-exists --no-owner "$DUMP"

# Médias : le dump accompagne media-<stamp>/ (local) et/ou
# media-bucket-<stamp>/ (bucket Supabase) dans le même dossier.
DOSSIER="$(dirname "$DUMP")"
STAMP="$(basename "$DUMP" .dump | sed 's/^destinees30-//')"

if [ -n "${MEDIA_LOCAL_DIR:-}" ] && [ -d "$DOSSIER/media-$STAMP" ]; then
  mkdir -p "$MEDIA_LOCAL_DIR"
  cp -r "$DOSSIER/media-$STAMP/." "$MEDIA_LOCAL_DIR/"
  echo "Médias locaux restaurés : $MEDIA_LOCAL_DIR"
fi

if [ -d "$DOSSIER/media-bucket-$STAMP" ]; then
  if [ -n "${NEXT_PUBLIC_SUPABASE_URL:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
    node "$(dirname "$0")/backup-medias.mjs" import "$DOSSIER/media-bucket-$STAMP"
  else
    echo "AVERTISSEMENT: bucket medias non restauré (variables Supabase absentes)" >&2
  fi
fi

echo "Restauré : $DUMP → $TARGET"
