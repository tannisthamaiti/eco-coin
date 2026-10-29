#!/usr/bin/env bash
# Adds ONE nginx location, /ecocoin/help/, to upload.escache.org so the Help
# Chat backend (pm2 `ecocoin-help`, 127.0.0.1:3010) is reachable at
# https://upload.escache.org/ecocoin/help/. Run it yourself in Git Bash (it asks
# for your sudo password on the server once):
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/help-chat/apps/help-chat/scripts/nginx-live.sh
#
# Backs the site file up first, runs `nginx -t`, reloads only if the test
# passes, and puts the backup back if it fails. If the location is already
# there it changes nothing.
#
# The step is copied to the server and run as a file, so ssh keeps your
# terminal for the sudo prompt (piping it into ssh leaves sudo without one).
set -euo pipefail
HOST=tannistha@46.224.12.240

STEP=$(mktemp)
trap 'rm -f "$STEP"' EXIT
cat > "$STEP" <<'REMOTE'
set -euo pipefail
SITE=/etc/nginx/sites-available/upload.escache.org
if grep -q "location /ecocoin/help/" "$SITE"; then
  echo "nginx already has /ecocoin/help/; nothing to change."
  exit 0
fi
BACKUP=/home/tannistha/upload.escache.org.bak-$(date +%Y%m%d-%H%M%S)
cp -p "$SITE" "$BACKUP"
echo "Backup: $BACKUP"

BLOCK=$(mktemp)
cat > "$BLOCK" <<'NGINX'
    # Eco-coin Help Chat (pm2 process ecocoin-help, 127.0.0.1:3010). Longer
    # prefix than /ecocoin/, so it wins only for /ecocoin/help/ and nothing
    # else changes. https://upload.escache.org/ecocoin/help/api/help/chat
    # -> 127.0.0.1:3010/api/help/chat. Up to 3 LLM rounds, hence 90s.
    location /ecocoin/help/ {
        proxy_pass http://127.0.0.1:3010/;
        proxy_http_version 1.1;
        proxy_set_header Host              $host;
        proxy_set_header X-Real-IP         $remote_addr;
        proxy_set_header X-Forwarded-For   $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        client_max_body_size 64k;
        proxy_read_timeout 90;
        proxy_send_timeout 30;
    }

NGINX
# Insert just above the existing Eco-Coin API block.
awk -v blockfile="$BLOCK" '
  /# Eco-Coin API \(pm2 process ecocoin-api/ && !done { while ((getline l < blockfile) > 0) print l; done=1 }
  { print }
  END { if (!done) exit 3 }
' "$BACKUP" > "$SITE" || { cp -p "$BACKUP" "$SITE"; rm -f "$BLOCK"; echo "Could not find where to insert; nothing changed."; exit 1; }
rm -f "$BLOCK"

if nginx -t; then
  systemctl reload nginx
  echo "nginx reloaded with /ecocoin/help/."
else
  cp -p "$BACKUP" "$SITE"
  echo "nginx -t failed; the original config is back and nginx was not reloaded."
  exit 1
fi
REMOTE

REMOTE_STEP=help-chat-nginx.sh
scp -q "$STEP" "$HOST:$REMOTE_STEP"
ssh -t "$HOST" "sudo bash ~/$REMOTE_STEP; rc=\$?; rm -f ~/$REMOTE_STEP; exit \$rc"

sleep 1
echo
echo "Public health check:"
curl -s -m 10 https://upload.escache.org/ecocoin/help/api/help/health; echo
echo "Done. Tell Claude what this printed."
