#!/usr/bin/env bash
# Builds the help-chat backend and deploys it to the Hetzner box as the pm2 app
# `ecocoin-help` on 127.0.0.1:3010. Touches nothing else on the box.
#
#   bash apps/help-chat/scripts/deploy.sh
#
# The server keeps its own .env in ~/ecocoin/apps/help-chat (never overwritten
# here). By default it points CEREBRAS_ENV_FILE at ~/geomec-model/.env, so the
# Cerebras key is read in place and never copied or printed.
set -euo pipefail
HOST=tannistha@46.224.12.240
APP_DIR=ecocoin/apps/help-chat
cd "$(dirname "$0")/.."

node scripts/build.mjs
STAMP=$(date +%Y%m%d-%H%M%S)
TAR="help-chat-$STAMP.tar.gz"
tar -czf "/tmp/$TAR" dist help package.json
scp -q "/tmp/$TAR" "$HOST:ecocoin-incoming/$TAR"
rm -f "/tmp/$TAR"

ssh "$HOST" bash -s -- "$TAR" "$APP_DIR" <<'REMOTE'
set -euo pipefail
TAR=$1; APP_DIR=$2
mkdir -p ~/"$APP_DIR"
cd ~/"$APP_DIR"
# Keep the previous build next to the new one for a quick rollback.
[ -d dist ] && rm -rf dist.prev && mv dist dist.prev
rm -rf help
tar -xzf ~/ecocoin-incoming/"$TAR"
if [ ! -f .env ]; then
  cat > .env <<ENV
PORT=3010
CEREBRAS_ENV_FILE=$HOME/geomec-model/.env
CEREBRAS_MODEL=gpt-oss-120b
ECOCOIN_API_BASE=https://upload.escache.org/ecocoin/api/v1
RATE_LIMIT_PER_HOUR=30
ENV
  chmod 600 .env
fi
# The standalone chat page (eco-coin-help.vercel.app) is gone; the verifier app
# asks through a same-origin proxy and needs no CORS entry.
sed -i '/^ALLOWED_ORIGINS=https:\/\/eco-coin-help\.vercel\.app$/d' .env
if pm2 describe ecocoin-help >/dev/null 2>&1; then
  pm2 restart ecocoin-help --update-env >/dev/null
else
  pm2 start dist/server.js --name ecocoin-help --cwd ~/"$APP_DIR" \
    --node-args="--max-old-space-size=128" --max-memory-restart 200M >/dev/null
fi
pm2 save >/dev/null
sleep 2
curl -s -m 5 http://127.0.0.1:3010/api/help/health; echo
REMOTE
