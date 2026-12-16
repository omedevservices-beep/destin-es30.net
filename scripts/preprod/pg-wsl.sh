#!/usr/bin/env bash
# =====================================================================
# DESTINÉES30.NET — base PostgreSQL 17 de PRÉPRODUCTION (WSL Ubuntu)
#
# Cluster séparé, uniquement des données fictives, jamais relié à la
# production :
#   · dossier  : ~/.destinees30-preprod/pg   (hors du dépôt)
#   · écoute   : 127.0.0.1 seulement, port ${PREPROD_PG_PORT:-5434}
#   · accès    : mot de passe scram-sha-256 (rôle « preprod »), lu sur
#                l'entrée standard à la première initialisation, jamais
#                écrit en clair sur la ligne de commande.
# Usage : bash scripts/preprod/pg-wsl.sh demarrer|arreter|etat
# =====================================================================
set -euo pipefail

BIN="${PG_BIN:-/usr/lib/postgresql/17/bin}"
RACINE="$HOME/.destinees30-preprod"
DATA="$RACINE/pg"
PORT="${PREPROD_PG_PORT:-5434}"
LOG="$RACINE/postgres.log"

action="${1:-etat}"

# Initialisation unique du cluster (mot de passe reçu sur stdin)
initialiser() {
  mkdir -p "$RACINE"
  chmod 700 "$RACINE"
  local fichier_mdp
  fichier_mdp="$(mktemp "$RACINE/mdp.XXXXXX")"
  # Le mot de passe arrive par l'entrée standard et ne vit que le temps de initdb
  head -c 512 > "$fichier_mdp"
  if [ ! -s "$fichier_mdp" ]; then
    rm -f "$fichier_mdp"
    echo "ERREUR : mot de passe attendu sur l'entrée standard pour la première initialisation." >&2
    exit 1
  fi
  "$BIN/initdb" -D "$DATA" -U preprod --pwfile="$fichier_mdp" \
    --auth-local=scram-sha-256 --auth-host=scram-sha-256 -E UTF8 --locale=C.UTF-8 >/dev/null
  rm -f "$fichier_mdp"
  echo ">> Cluster de préproduction initialisé ($DATA)."
}

est_pret() {
  "$BIN/pg_isready" -q -h 127.0.0.1 -p "$PORT"
}

case "$action" in
  demarrer)
    [ -d "$DATA/base" ] || initialiser
    if ! est_pret; then
      # Écoute locale uniquement ; fsync coupé : base jetable, données fictives
      "$BIN/pg_ctl" -D "$DATA" -l "$LOG" \
        -o "-p $PORT -k $RACINE -c listen_addresses=127.0.0.1 -c fsync=off" -w start >/dev/null
    fi
    est_pret && echo ">> Préproduction PostgreSQL prête sur 127.0.0.1:$PORT"
    ;;
  arreter)
    if est_pret; then "$BIN/pg_ctl" -D "$DATA" -m fast stop >/dev/null; fi
    echo ">> Préproduction PostgreSQL arrêtée."
    ;;
  etat)
    if est_pret; then echo "en marche (port $PORT)"; else echo "arrêtée"; fi
    ;;
  *)
    echo "Usage : $0 demarrer|arreter|etat" >&2
    exit 2
    ;;
esac
