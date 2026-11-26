#!/usr/bin/env bash
# Deploys the upload service to the Hetzner box as the pm2 app `ecocoin-uploads`
# on 127.0.0.1:3011. Touches nothing else on the box.
#
#   bash apps/upload-service/scripts/deploy.sh
#
# The server keeps its own .env in ~/ecocoin/apps/upload-service (never overwritten
# here). It points R2_ENV_FILE at ~/ecocoin/apps/api/.env, so the R2 keys are read
# in place and never copied or printed.
set -euo pipefail
HOST=tannistha@46.224.12.240
APP_DIR=ecocoin/apps/upload-service
cd "$(dirname "$0")/.."

# Rebuild when the dependencies are installed; otherwise use the dist/ that is there.
if [ -d node_modules/esbuild ]; then node scripts/build.mjs; fi
[ -f dist/server.cjs ] || { echo "dist/server.cjs is missing. Run pnpm install, then this again."; exit 1; }
STAMP=$(date +%Y%m%d-%H%M%S)
TAR="upload-service-$STAMP.tar.gz"
tar -czf "/tmp/$TAR" dist package.json
ssh "$HOST" 'mkdir -p ~/ecocoin-incoming'
scp -q "/tmp/$TAR" "$HOST:ecocoin-incoming/$TAR"
rm -f "/tmp/$TAR"

ssh "$HOST" bash -s -- "$TAR" "$APP_DIR" <<'REMOTE'
set -euo pipefail
TAR=$1; APP_DIR=$2
mkdir -p ~/"$APP_DIR"
cd ~/"$APP_DIR"
[ -d dist ] && rm -rf dist.prev && mv dist dist.prev
tar -xzf ~/ecocoin-incoming/"$TAR"
rm -f ~/ecocoin-incoming/"$TAR"
if [ ! -f .env ]; then
  cat > .env <<ENV
PORT=3011
R2_ENV_FILE=$HOME/ecocoin/apps/api/.env
VERIFIER_R2_BUCKET=barterwater-videos
VERIFIER_PREFIX=verifier/
DEMO_UPLOADS_PER_HOUR=30
ALLOWED_ORIGINS=https://eco-coin-contract.vercel.app,https://eco-coin-verifier-trial.vercel.app
ENV
  chmod 600 .env
fi
set -a; . ./.env; set +a
if pm2 describe ecocoin-uploads >/dev/null 2>&1; then
  pm2 restart ecocoin-uploads --update-env >/dev/null
else
  pm2 start dist/server.cjs --name ecocoin-uploads --cwd ~/"$APP_DIR" \
    --node-args="--max-old-space-size=192" --max-memory-restart 300M >/dev/null
fi
pm2 save >/dev/null
sleep 2
echo "Health on the server:"
curl -s -m 10 http://127.0.0.1:3011/health; echo
REMOTE
