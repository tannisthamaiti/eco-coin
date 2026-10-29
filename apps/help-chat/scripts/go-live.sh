#!/usr/bin/env bash
# Puts the Help Chat backend live at https://upload.escache.org/ecocoin/help/
# Run it yourself in Git Bash (it asks for your sudo password on the server once):
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/help-chat/apps/help-chat/scripts/go-live.sh
#
# 1. Deploys the latest build as pm2 app `ecocoin-help` on 127.0.0.1:3010
#    (deploy.sh; ecocoin-api and the recitation-worker are not touched).
# 2. Adds ONE nginx location, /ecocoin/help/, to upload.escache.org: backs the
#    file up first, runs `nginx -t`, reloads only if the test passes, and puts
#    the backup back if it fails. Running it twice changes nothing the second time.
set -euo pipefail
HOST=tannistha@46.224.12.240

bash "$(dirname "$0")/deploy.sh"

ssh -t "$HOST" 'sudo bash -s' <<'REMOTE'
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
' "$BACKUP" > "$SITE" || { cp -p "$BACKUP" "$SITE"; echo "Could not find where to insert; nothing changed."; exit 1; }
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

sleep 1
echo
echo "Public health check:"
curl -s -m 10 https://upload.escache.org/ecocoin/help/api/help/health; echo
echo "Done. Tell Claude what this printed."
