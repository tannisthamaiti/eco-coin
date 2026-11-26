#!/usr/bin/env bash
# Puts POST /v1/uploads live at https://upload.escache.org/ecocoin/uploads/v1/uploads
# Run it yourself in Git Bash (it asks for your sudo password on the server once):
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/eco-coin-verifier/apps/upload-service/scripts/go-live.sh
#
# 1. deploy.sh: pm2 app ecocoin-uploads on 127.0.0.1:3011 (nothing else touched).
# 2. nginx-live.sh: one nginx location, /ecocoin/uploads/ (skipped if already there).
# 3. Uploads a tiny test PNG both ways (the file itself, then presign + PUT + complete)
#    through the public address and prints the replies.
set -euo pipefail
HERE="$(dirname "$0")"
bash "$HERE/deploy.sh"
bash "$HERE/nginx-live.sh"
sleep 1
echo
echo "Public health check:"
curl -s -m 10 https://upload.escache.org/ecocoin/uploads/health; echo
echo "Test upload (a tiny PNG):"
printf '\x89PNG\r\n\x1a\n' > /tmp/eco-upload-test.png
curl -s -m 30 -F "file=@/tmp/eco-upload-test.png;type=image/png" https://upload.escache.org/ecocoin/uploads/v1/uploads; echo
echo "Presigned test: presign, PUT, complete:"
PLAN=$(curl -s -m 30 -F "mime=image/png" https://upload.escache.org/ecocoin/uploads/v1/uploads/presign)
echo "$PLAN" | sed 's/X-Amz-[^"&]*/.../g'; echo
URL=$(echo "$PLAN" | sed -n 's/.*"url":"\([^"]*\)".*/\1/p' | sed 's/\\u0026/\&/g')
ID=$(echo "$PLAN" | sed -n 's/.*"uploadId":"\([^"]*\)".*/\1/p')
if [ -n "$URL" ] && [ -n "$ID" ]; then
  curl -s -m 30 -o /dev/null -w "PUT: %{http_code}\n" -X PUT -H "Content-Type: image/png" --data-binary @/tmp/eco-upload-test.png "$URL"
  curl -s -m 60 -X POST https://upload.escache.org/ecocoin/uploads/v1/uploads/$ID/complete; echo
fi
rm -f /tmp/eco-upload-test.png
echo "Done. Send Claude what this printed."
