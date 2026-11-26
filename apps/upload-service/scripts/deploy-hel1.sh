#!/usr/bin/env bash
# Deploys the upload service to the hel1 box (2.29.205.8, `ssh hel1`, root).
#
#   bash apps/upload-service/scripts/deploy-hel1.sh
#
# On the box (set up once, never overwritten here):
#   /opt/ecocoin-uploads/dist/server.cjs   the bundled service
#   /etc/ecocoin-uploads/config.env        port, bucket, prefix, origins (systemd EnvironmentFile)
#   /etc/ecocoin-uploads/r2.env            R2 keys, root:ecocoin 640, read by the app; never printed
#   systemd unit ecocoin-uploads           node on 127.0.0.1:3011, user ecocoin
#   nginx site ecocoin-uploads             TLS, 1 MB body cap, 30 req/min per IP
# Video bytes never pass through the box: browsers PUT them straight to R2.
set -euo pipefail
HOST=${HOST:-hel1}
cd "$(dirname "$0")/.."

if [ -d node_modules/esbuild ]; then node scripts/build.mjs; fi
[ -f dist/server.cjs ] || { echo "dist/server.cjs is missing. Run pnpm install, then this again."; exit 1; }
scp -q dist/server.cjs "$HOST:/tmp/ecocoin-uploads-server.cjs"
ssh "$HOST" bash -s <<'REMOTE'
set -euo pipefail
D=/opt/ecocoin-uploads/dist
[ -f $D/server.cjs ] && cp -p $D/server.cjs $D/server.cjs.prev
install -o root -g root -m 644 /tmp/ecocoin-uploads-server.cjs $D/server.cjs
rm -f /tmp/ecocoin-uploads-server.cjs
systemctl restart ecocoin-uploads
sleep 2
systemctl is-active ecocoin-uploads
curl -s -m 10 http://127.0.0.1:3011/health; echo
REMOTE
