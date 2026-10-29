#!/usr/bin/env bash
# Puts the Help Chat backend live at https://upload.escache.org/ecocoin/help/
# Run it yourself in Git Bash (it asks for your sudo password on the server once):
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/help-chat/apps/help-chat/scripts/go-live.sh
#
# 1. Deploys the latest build as pm2 app `ecocoin-help` on 127.0.0.1:3010
#    (deploy.sh; ecocoin-api and the recitation-worker are not touched).
#    Skipped if that app already answers its health check; FORCE_DEPLOY=1
#    deploys anyway.
# 2. Adds ONE nginx location, /ecocoin/help/ (nginx-live.sh). Skipped on the
#    server if the location is already there.
# Running it twice changes nothing the second time.
set -euo pipefail
HOST=tannistha@46.224.12.240
HERE="$(dirname "$0")"

if [ "${FORCE_DEPLOY:-}" != 1 ] &&
   ssh "$HOST" 'curl -sf -m 5 http://127.0.0.1:3010/api/help/health' | grep -q '"ok":true'; then
  echo "ecocoin-help is already healthy on 3010; skipping redeploy (FORCE_DEPLOY=1 to redeploy)."
else
  bash "$HERE/deploy.sh"
fi

bash "$HERE/nginx-live.sh"
