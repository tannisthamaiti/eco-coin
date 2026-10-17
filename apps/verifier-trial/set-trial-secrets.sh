#!/usr/bin/env bash
# Copies the verifier trial's secret settings into Vercel (Preview only) from
# where they already live. Run it yourself, in Git Bash:
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/eco-coin-verifier/apps/verifier-trial/set-trial-secrets.sh
#
# It never prints a value. After each add it reads Vercel's list back and only
# reports "saved" when the name is really there. Sources:
#   CEREBRAS_API_KEY             geomec-model/.env on this laptop
#   VERIFIER_INDEX_SUPABASE_KEY  SUPABASE_SERVICE_ROLE_KEY in earthscan-geo/.env.local
#   R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_PUBLIC_BASE_URL
#                                ~/ecocoin/apps/api/.env on the Hetzner server (over ssh)
set -uo pipefail

SCOPE=tannisthamaitis-projects
DOCS="/c/Users/Lenovo/OneDrive/Documents/earthscan-geomech-extension"
cd "$(dirname "$0")/dist" || { echo "Cannot find the dist folder next to this script."; exit 1; }

value_from() { grep -E "^$2=" "$1" 2>/dev/null | tail -1 | cut -d= -f2- | tr -d '"\r'; }
listed() { vercel env ls preview --scope "$SCOPE" --non-interactive 2>/dev/null | grep -qE "^[[:space:]]+$1[[:space:]]"; }

add() {
  local name="$1" value="$2"
  if [ -z "$value" ]; then echo "  $name: value not found in its source file, skipped"; return; fi
  vercel env rm "$name" preview --yes --scope "$SCOPE" --non-interactive >/dev/null 2>&1 || true
  printf '%s' "$value" | vercel env add "$name" preview --scope "$SCOPE" --non-interactive >/tmp/vercel-env-add.log 2>&1
  if listed "$name"; then
    echo "  $name: saved to Preview"
  else
    echo "  $name: NOT saved. Vercel said:"
    # Show Vercel's own message (it contains no secret values), minus blank lines.
    grep -vE "^\s*$" /tmp/vercel-env-add.log | tail -6 | sed 's/^/      /'
  fi
  rm -f /tmp/vercel-env-add.log
}

echo "Setting Preview environment variables for eco-coin-verifier-trial ($SCOPE)"
add CEREBRAS_API_KEY "$(value_from "$DOCS/geomec-model/.env" CEREBRAS_API_KEY)"
add VERIFIER_INDEX_SUPABASE_KEY "$(value_from "$DOCS/earthscan-geo/.env.local" SUPABASE_SERVICE_ROLE_KEY)"
for k in R2_ACCOUNT_ID R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_PUBLIC_BASE_URL; do
  add "$k" "$(ssh -o BatchMode=yes tannistha@46.224.12.240 "grep -E '^$k=' ~/ecocoin/apps/api/.env | tail -1 | cut -d= -f2- | tr -d '\"\r'")"
done
echo "Done. Send Claude the lines above."
