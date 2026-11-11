#!/usr/bin/env bash
# Makes a new shared secret for the Help Chat report and puts it in the two
# places that need it. Run it yourself in Git Bash:
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/help-chat/apps/help-chat/scripts/set-report-secret.sh
#
#   1. HELP_REPORT_SECRET in ~/ecocoin/apps/help-chat/.env on the Hetzner box,
#      then restarts pm2 `ecocoin-help` so it is read.
#   2. HELP_REPORT_SECRET in Vercel (Preview + Production) for
#      eco-coin-verifier-trial. Redeploy the verifier afterwards.
#
# The secret is never printed and never passed on a command line: it goes to
# ssh and vercel on stdin. Running it again replaces the secret in both places.
set -uo pipefail
HOST=tannistha@46.224.12.240
SCOPE=tannisthamaitis-projects
VERIFIER_DIST="/c/Users/Lenovo/dev/Eco-coin-main/eco-coin-verifier/apps/verifier-trial/dist"

SECRET=$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))")
[ ${#SECRET} -eq 64 ] || { echo "Could not make a secret (is node installed?)."; exit 1; }

echo "Server:"
ssh "$HOST" 'set -e; cd ~/ecocoin/apps/help-chat; read -r S
tmp=$(mktemp); grep -v "^HELP_REPORT_SECRET=" .env > "$tmp" || true
printf "HELP_REPORT_SECRET=%s\n" "$S" >> "$tmp"; cat "$tmp" > .env; rm -f "$tmp"; chmod 600 .env
pm2 restart ecocoin-help --update-env >/dev/null
echo "  HELP_REPORT_SECRET: saved in .env; ecocoin-help restarted"' <<< "$SECRET" || { echo "  NOT saved on the server; nothing changed in Vercel."; exit 1; }

echo "Vercel (eco-coin-verifier-trial):"
cd "$VERIFIER_DIST" || { echo "  Cannot find $VERIFIER_DIST. Build the verifier first (node build.mjs)."; exit 1; }
for target in preview production; do
  vercel env rm HELP_REPORT_SECRET "$target" --yes --scope "$SCOPE" --non-interactive >/dev/null 2>&1 || true
  if printf '%s' "$SECRET" | vercel env add HELP_REPORT_SECRET "$target" --scope "$SCOPE" --non-interactive >/dev/null 2>&1 \
     && vercel env ls "$target" --scope "$SCOPE" --non-interactive 2>/dev/null | grep -qE "^[[:space:]]+HELP_REPORT_SECRET[[:space:]]"; then
    echo "  HELP_REPORT_SECRET: saved ($target)"
  else
    echo "  HELP_REPORT_SECRET: NOT saved ($target). Run this script again."
  fi
done
unset SECRET
echo "Done. Now redeploy the verifier so it picks up the secret, and send Claude the lines above."
