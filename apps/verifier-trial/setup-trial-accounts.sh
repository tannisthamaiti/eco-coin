#!/usr/bin/env bash
# Creates the trial's login accounts and saves them in Vercel. Run it yourself:
#
#   bash /c/Users/Lenovo/dev/Eco-coin-main/eco-coin-verifier/apps/verifier-trial/setup-trial-accounts.sh
#
# You choose each username, role and password. Passwords are typed hidden and
# never stored or sent anywhere: only a salted scrypt hash goes into Vercel
# (TRIAL_ACCOUNTS), plus a fresh random signing key for login cookies
# (TRIAL_SESSION_SECRET). Running it again replaces the whole account list.
set -uo pipefail

SCOPE=tannisthamaitis-projects
cd "$(dirname "$0")/dist" || { echo "Cannot find the dist folder next to this script."; exit 1; }

hash() {  # prints {"username","role","salt","hash"} for one account; password read from stdin
  node -e '
    const crypto = require("crypto");
    let pw = ""; process.stdin.on("data", d => pw += d).on("end", () => {
      const salt = crypto.randomBytes(16).toString("hex");
      const hash = crypto.scryptSync(pw, salt, 32, { N: 16384, r: 8, p: 1 }).toString("hex");
      process.stdout.write(JSON.stringify({ username: process.argv[1], role: process.argv[2], salt, hash }));
    });' "$1" "$2"
}

accounts=()
echo "Create login accounts for the verifier trial. Leave the username empty when done."
while true; do
  read -r -p "Username (3-32 lower-case letters, digits, - or _): " u
  [ -z "$u" ] && break
  if ! [[ "$u" =~ ^[a-z0-9_-]{3,32}$ ]]; then echo "  Not a valid username, try again."; continue; fi
  read -r -p "Role for $u (admin or user): " r
  if [ "$r" != "admin" ] && [ "$r" != "user" ]; then echo "  Role must be admin or user, try again."; continue; fi
  read -r -s -p "Password for $u (at least 10 characters, hidden): " p1; echo
  read -r -s -p "Repeat the password: " p2; echo
  if [ "$p1" != "$p2" ]; then echo "  The passwords do not match, try again."; continue; fi
  if [ ${#p1} -lt 10 ]; then echo "  Use at least 10 characters, try again."; continue; fi
  accounts+=("$(printf '%s' "$p1" | hash "$u" "$r")")
  unset p1 p2
  echo "  $u ($r) ready."
done
[ ${#accounts[@]} -eq 0 ] && { echo "No accounts entered, nothing changed."; exit 0; }

list="[$(IFS=,; echo "${accounts[*]}")]"
session_secret=$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')

save() {  # name value env
  vercel env rm "$1" "$3" --yes --scope "$SCOPE" --non-interactive >/dev/null 2>&1 || true
  printf '%s' "$2" | vercel env add "$1" "$3" --scope "$SCOPE" --non-interactive >/dev/null 2>&1
  vercel env ls "$3" --scope "$SCOPE" --non-interactive 2>/dev/null | grep -qE "^[[:space:]]+$1[[:space:]]" \
    && echo "  $1: saved ($3)" || echo "  $1: NOT saved ($3)"
}
for envname in preview production; do
  save TRIAL_ACCOUNTS "$list" "$envname"
  save TRIAL_SESSION_SECRET "$session_secret" "$envname"
done
echo "Done: ${#accounts[@]} account(s). Tell Claude, who will redeploy so the logins take effect."
