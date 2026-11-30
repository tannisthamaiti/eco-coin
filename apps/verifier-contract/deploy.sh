#!/usr/bin/env bash
# Puts this FastAPI contract on Vercel. The Swagger page is at <url>/docs.
set -euo pipefail
cd "$(dirname "$0")"
npx --yes vercel@latest deploy --prod --yes
