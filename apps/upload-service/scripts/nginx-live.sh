#!/usr/bin/env bash
# Adds ONE nginx location, /ecocoin/uploads/, to upload.escache.org so the upload
# service (pm2 `ecocoin-uploads`, 127.0.0.1:3011) is reachable at
# https://upload.escache.org/ecocoin/uploads/v1/uploads. Asks for your sudo
# password on the server once.
#
# Files up to 200 MB are passed straight through to the service
# (proxy_request_buffering off), so nginx writes nothing to the nearly full disk.
# Backs the site file up first, runs `nginx -t`, reloads only if it passes, and
# puts the backup back if it fails. Changes nothing if the location is there.
set -euo pipefail
HOST=tannistha@46.224.12.240

STEP=$(mktemp)
trap 'rm -f "$STEP"' EXIT
cat > "$STEP" <<'REMOTE'
set -euo pipefail
SITE=/etc/nginx/sites-available/upload.escache.org
if grep -q "location /ecocoin/uploads/" "$SITE"; then
  echo "nginx already has /ecocoin/uploads/; nothing to change."
  exit 0
fi
BACKUP=/home/tannistha/upload.escache.org.bak-$(date +%Y%m%d-%H%M%S)
cp -p "$SITE" "$BACKUP"
echo "Backup: $BACKUP"

BLOCK=$(mktemp)
cat > "$BLOCK" <<'NGINX'
    # Eco-coin single-file uploads, contract v1 POST /v1/uploads (pm2 process
    # ecocoin-uploads, 127.0.0.1:3011). Streams to R2; no buffering on disk.
    location /ecocoin/uploads/ {
        proxy_pass http://127.0.0.1:3011/;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 201m;
        proxy_request_buffering off;
        proxy_read_timeout 600;
        proxy_send_timeout 600;
        client_body_timeout 600;
    }

NGINX
awk -v blockfile="$BLOCK" '
  /# Eco-Coin API \(pm2 process ecocoin-api/ && !done { while ((getline l < blockfile) > 0) print l; done=1 }
  { print }
  END { if (!done) exit 3 }
' "$BACKUP" > "$SITE" || { cp -p "$BACKUP" "$SITE"; rm -f "$BLOCK"; echo "Could not find where to insert; nothing changed."; exit 1; }
rm -f "$BLOCK"

if nginx -t; then
  systemctl reload nginx
  echo "nginx reloaded with /ecocoin/uploads/."
else
  cp -p "$BACKUP" "$SITE"
  echo "nginx -t failed; the original config is back and nginx was not reloaded."
  exit 1
fi
REMOTE

REMOTE_STEP=upload-service-nginx.sh
scp -q "$STEP" "$HOST:$REMOTE_STEP"
ssh -t "$HOST" "sudo bash ~/$REMOTE_STEP; rc=\$?; rm -f ~/$REMOTE_STEP; exit \$rc"
