#!/usr/bin/env bash
# =====================================================================
# DESTINÉES30.NET — PostgreSQL 17 local SANS droits root ni Docker
# Extrait les paquets Debian avec dpkg -x, initialise un cluster
# éphémérique sur le port ${PG_PORT:-5433} (authentification trust,
# usage de test uniquement — jamais exposé en production).
# =====================================================================
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PGDIR="$ROOT/.pg-local"
BIN="$PGDIR/usr/lib/postgresql/17/bin"
DATA="$PGDIR/data"
PORT="${PG_PORT:-5433}"
LOG="$PGDIR/postgres.log"

mkdir -p "$PGDIR"

if [ ! -x "$BIN/postgres" ]; then
  echo ">> PostgreSQL17 absent — préparation du paquet Debian (sans root)…"
  mkdir -p "$PGDIR/debs" "$PGDIR/apt/lists/partial" "$PGDIR/apt/cache/archives/partial"
  (
    cd "$PGDIR/debs"
    if ! ls ./*.deb >/dev/null 2>&1; then
      apt-get update \
        -o Dir::State::Lists="$PGDIR/apt/lists" \
        -o Dir::State::Cache="$PGDIR/apt/cache" \
        -o APT::Get::List-Cleanup=0 >/dev/null
      apt-get download -o Dir::State::Lists="$PGDIR/apt/lists" postgresql-17 >/dev/null
    fi
    for d in ./*.deb; do dpkg -x "$d" "$PGDIR"; done
  )
fi

if [ ! -x "$BIN/postgres" ]; then
  echo "ERREUR: impossible d'obtenir les binaires postgresql-17." >&2
  exit 1
fi

if [ ! -d "$DATA/base" ]; then
  echo ">> Initialisation du cluster ($DATA)…"
  rm -rf "$DATA"
  mkdir -p "$DATA"
  chmod 700 "$DATA"
  "$BIN/initdb" -D "$DATA" -U postgres -A trust -E UTF8 --locale=C.UTF-8 >/dev/null
fi

if ! "$( [ -x "$BIN/pg_isready" ] && echo "$BIN/pg_isready" || command -v pg_isready )" -q -h 127.0.0.1 -p "$PORT"; then
  echo ">> Démarrage sur le port $PORT…"
  "$BIN/pg_ctl" -D "$DATA" -l "$LOG" -o "-p $PORT -k $PGDIR -c listen_addresses=127.0.0.1 -c fsync=off" -w start >/dev/null
fi

"$( [ -x "$BIN/pg_isready" ] && echo "$BIN/pg_isready" || command -v pg_isready )" -h 127.0.0.1 -p "$PORT" && echo ">> PostgreSQL17 prêt : postgresql://postgres@127.0.0.1:$PORT/postgres"
