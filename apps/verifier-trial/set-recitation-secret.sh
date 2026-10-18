#!/usr/bin/env bash
# Copies the recitation checker's shared secret from the Hetzner worker's env
# file into the Vercel trial (Production), so the worker can claim
# jobs from /api/v1/recitations/worker/*. The value goes straight from ssh into
# `vercel env add` and is never printed.
#
#   bash apps/verifier-trial/set-recitation-secret.sh
#
# Then redeploy the trial (vercel deploy --prod from apps/verifier-trial/dist).
set -euo pipefail
SCOPE=tannisthamaitis-projects
HOST=tannistha@46.224.12.240
cd "$(dirname "$0")/dist"

VALUE=$(ssh "$HOST" 'grep -E "^RECITATION_WORKER_SECRET=" ~/recitation-worker/worker.env | cut -d= -f2- | tr -d "\r\"'"'"'"')
if [ "${#VALUE}" -lt 32 ]; then
  echo "The secret on the server is missing or shorter than 32 characters; nothing was changed." >&2
  exit 1
fi

for ENV in production; do  # Preview would stop at a "Git branch?" question; the live site only uses Production
  npx vercel env rm RECITATION_WORKER_SECRET "$ENV" --yes --scope "$SCOPE" >/dev/null 2>&1 || true
  printf %s "$VALUE" | npx vercel env add RECITATION_WORKER_SECRET "$ENV" --scope "$SCOPE" >/dev/null
done
unset VALUE

if npx vercel env ls production --scope "$SCOPE" 2>/dev/null | grep -q RECITATION_WORKER_SECRET; then
  echo "RECITATION_WORKER_SECRET saved for Production (value not shown)."
else
  echo "Could not confirm RECITATION_WORKER_SECRET in the Vercel env list." >&2
  exit 1
fi
