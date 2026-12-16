#!/usr/bin/env bash
# =====================================================================
# verifier-workflow.sh — exécute LOCALEMENT les étapes de
# .github/workflows/backup.yml (le runner GitHub n'est pas disponible
# dans ce sandbox : harnais équivalent, mêmes commandes).
#
# Scénario imposé par la revue v2 (point3) :
#  1. npm ci                       (setup-node + dépendances)
#   2. contrôle pg_dump ↔ serveur
#   3. pg_dump chiffré (age si dispo) → dump produit
#   4. export médias EN ÉCHEC simulé (bucket injoignable)
#   5. téléversement : le dump PART MALGRÉ l'échec médias
#   6. le job se termine EN ÉCHEC (exit !=0) — sauvegarde incomplète
#
# Sortie : journal détaillé + récapitulatif ; exit = statut du « job ».
# =====================================================================
set -uo pipefail

RACINE="$(cd "$(dirname "$0")/.." && pwd)"
cd "$RACINE"
DOSSIER="$(mktemp -d /tmp/verifier-workflow-XXXXXX)"
STOCKAGE_EXTERNE="$DOSSIER/s3-simule"   # « bucket » hors projet Supabase
mkdir -p "$STOCKAGE_EXTERNE"

STATUT_MEDIA="succès"
ECHAPPE=0

etape() { printf '\n=== ÉTAPE %s ===\n' "$1"; }

etape "1/6 — npm ci (équivalent setup-node + dépendances)"
if npm ci --no-audit --no-fund; then
  echo "OK : npm ci"
else
  echo "ÉCHEC : npm ci"; ECHAPPE=1
fi

etape "2/6 — contrôle pg_dump ↔ version du serveur"
DATABASE_URL="${DATABASE_URL:-postgresql://postgres@127.0.0.1:5433/destinees30}"
SERVEUR="$(psql "$DATABASE_URL" -tAc 'SHOW server_version')"
MAJ_SERVEUR="$(echo "$SERVEUR" | grep -oE '^[0-9]+')"
MAJ_DUMP="$(pg_dump --version | grep -oE '[0-9]+' | head -1)"
echo "pg_dump majeur=$MAJ_DUMP — serveur majeur=$MAJ_SERVEUR ($SERVEUR)"
if [ "$MAJ_DUMP" -lt "$MAJ_SERVEUR" ]; then
  echo "ÉCHEC : pg_dump plus ancien que le serveur"; exit 1
fi
echo "OK : versions compatibles"

etape "3/6 — pg_dump (schémas public + auth, SANS suppression des privilèges)"
STAMP="$(date +%Y%m%d-%H%M%S)"
SCHEMAS=(-n public -n auth)
if psql "$DATABASE_URL" -tAc "SELECT 1 FROM pg_namespace WHERE nspname = 'storage'" | grep -q 1; then
  SCHEMAS+=(-n storage)
fi
if pg_dump --dbname="$DATABASE_URL" --format=custom --no-owner \
     "${SCHEMAS[@]}" -f "$DOSSIER/destinees30-$STAMP.dump"; then
  echo "OK : dump $(stat -c%s "$DOSSIER/destinees30-$STAMP.dump") octets"
else
  echo "ÉCHEC : pg_dump"; exit 1
fi
if command -v age >/dev/null 2>&1; then
  age -r "${BACKUP_AGE_PUBKEY:-age1test}" -o "$DOSSIER/destinees30-$STAMP.dump.age" \
    "$DOSSIER/destinees30-$STAMP.dump" && echo "OK : chiffrement age"
else
  # Étape chiffrement non exécutable ici : simulée, déclarée non vérifiée.
  cp "$DOSSIER/destinees30-$STAMP.dump" "$DOSSIER/destinees30-$STAMP.dump.age"
  echo "SIMULATION : age absent localement — fichier copié non chiffré (non vérifié)"
fi

etape "4/6 — export médias EN ÉCHEC simulé (continue-on-error)"
if NEXT_PUBLIC_SUPABASE_URL="http://127.0.0.1:9" \
   SUPABASE_SERVICE_ROLE_KEY="invalide" \
   node scripts/backup-medias.mjs export "$DOSSIER/media-bucket-$STAMP" 2>"$DOSSIER/medias.err"; then
  echo "inattendu : export médias réussi"
else
  STATUT_MEDIA="échec"
  echo "OK (simulé) : export médias en échec — $(head -1 "$DOSSIER/medias.err")"
  echo "→ l'étape continue-on-error laisse poursuivre (le dump n'est PAS perdu)"
fi

etape "5/6 — téléverser le dump vers le stockage externe (S3 simulé, hors Supabase)"
for F in "destinees30-$STAMP.dump.age" "media-bucket-$STAMP.tar.gz.age"; do
  if [ ! -f "$DOSSIER/$F" ]; then
    echo "Absent (étape en échec) : $F — le reste est téléversé."
    continue
  fi
  cp "$DOSSIER/$F" "$STOCKAGE_EXTERNE/$F"
  echo "téléversé : s3://simule/$F"
done
if [ -f "$STOCKAGE_EXTERNE/destinees30-$STAMP.dump.age" ]; then
  echo "OK : dump présent en dépit de l'échec médias"
else
  echo "ÉCHEC : dump perdu"; ECHAPPE=1
fi

etape "6/6 — statut final du job"
if [ "$STATUT_MEDIA" = "échec" ]; then
  echo "ÉCHEC DE L'ÉTAPE MÉDIAS → le job se termine EN ÉCHEC (exit1),"
  echo "mais le dump est conservé (étape5 + artefact)."
  ECHAPPE=1
fi

printf '\n--- RÉCAPITULATIF ---\n'
printf 'dump produit        : OUI (%s octets)\n' "$(stat -c%s "$DOSSIER/destinees30-$STAMP.dump" 2>/dev/null || echo 0)"
printf 'export médias       : %s\n' "$STATUT_MEDIA"
printf 'dump téléversé      : %s\n' "$([ -f "$STOCKAGE_EXTERNE/destinees30-$STAMP.dump.age" ] && echo OUI || echo NON)"
if [ "$ECHAPPE" -eq 0 ]; then
  printf 'statut du job       : SUCCÈS\n'
else
  printf 'statut du job       : ÉCHEC (attendu — échec médias)\n'
fi
printf 'artefacts locaux    : %s\n' "$DOSSIER"
exit "$ECHAPPE"
