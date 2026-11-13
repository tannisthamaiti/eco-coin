#!/usr/bin/env bash
# Deploys the eco-coin API docs (static site) to Vercel as a Vercel project named after this folder (eco-coin-api-docs).
# Run from this folder in Git Bash:   bash deploy.sh
set -euo pipefail
cd "$(dirname "$0")"
npx --yes vercel@latest deploy --prod --yes
