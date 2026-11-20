#!/usr/bin/env bash
# Puts the RAG search key into Vercel (Preview + Production) as RAG_API_KEY.
# The RAG service takes the same Cerebras key the Help chat uses on Hetzner, so
# this reads the Help chat's key over ssh and pipes it to Vercel. It never
# prints the key. Run it yourself, in Git Bash, then build and deploy:
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/eco-coin-verifier/apps/verifier-trial/set-rag-key.sh
set -uo pipefail

SCOPE=tannisthamaitis-projects
HOST=tannistha@46.224.12.240
cd "$(dirname "$0")/dist" || { echo "Cannot find the dist folder next to this script. Run node build.mjs first."; exit 1; }

# The Help chat's own .env wins; otherwise it reads the file CEREBRAS_ENV_FILE names.
KEY="$(ssh -o BatchMode=yes "$HOST" '
  get() { grep -E "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d "\"\r"; }
  H=~/ecocoin/apps/help-chat/.env
  K=$(get "$H" CEREBRAS_API_KEY)
  if [ -z "$K" ]; then F=$(get "$H" CEREBRAS_ENV_FILE); K=$(get "${F:-$HOME/geomec-model/.env}" CEREBRAS_API_KEY); fi
  printf "%s" "$K"')"
[ -n "$KEY" ] || { echo "Could not read the Help chat's Cerebras key on the server. Nothing changed."; exit 1; }

for target in preview production; do
  vercel env rm RAG_API_KEY "$target" --yes --scope "$SCOPE" --non-interactive >/dev/null 2>&1 || true
  if printf '%s' "$KEY" | vercel env add RAG_API_KEY "$target" --scope "$SCOPE" --non-interactive >/dev/null 2>&1; then
    echo "  RAG_API_KEY: saved ($target)"
  else
    echo "  RAG_API_KEY: NOT saved ($target)"
  fi
done
unset KEY
echo "Now deploy: npx vercel deploy dist --prod --scope $SCOPE   (from apps/verifier-trial)"
