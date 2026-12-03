#!/usr/bin/env bash
# check-prod-build-leakage.sh — fail if a built frontend contains dev-environment leakage.
#
# Backs infra/PROD-RUNBOOK.md §11 row 14 ("Production frontend builds are prod-only").
# Vite inlines every VITE_* value at build time, so a bundle built under dev values carries
# them into the static output. Run this against the production build output before deploying
# (or as retroactive evidence against an artifact already produced).
#
# Usage:
#   check-prod-build-leakage.sh <dist-dir> [dev-id-1 dev-id-2 ...]
#
# Always searched (fixed strings, case-sensitive):
#   -dev        dev host fragment (…-dev.azurestaticapps.net, …-dev.azurewebsites.net)
#   localhost
#   pk_test_    Stripe test publishable key prefix
# Any further arguments are extra literal strings to search for (the dev Entra tenant id and
# client id). The caller must read those from the `dev` GitHub environment at call time.
# NEVER hard-code a real dev id in this script.
#
# Example:
#   npm run build   # under the production VITE_* environment
#   DEV_CLIENT_ID=$(gh variable get VITE_MSAL_CLIENT_ID --env dev -R Fair-Technology/restaurant-ordering-system-admin)
#   DEV_TENANT_ID=$(gh variable get VITE_MSAL_TENANT_ID --env dev -R Fair-Technology/restaurant-ordering-system-admin)
#   infra/scripts/check-prod-build-leakage.sh dist "$DEV_CLIENT_ID" "$DEV_TENANT_ID"
#
# Exit codes: 0 clean, 1 leakage found, 2 usage error.

if [ $# -lt 1 ] || [ ! -d "$1" ]; then
  echo "usage: $0 <dist-dir> [dev-id-1 dev-id-2 ...]" >&2
  echo "error: first argument must be an existing build output directory" >&2
  exit 2
fi

dist="$1"
shift

found=0
check() {
  # $1 = literal pattern; skip empty strings (an unset gh variable would match everything)
  [ -n "$1" ] || return 0
  files=$(grep -rlF -- "$1" "$dist" 2>/dev/null)
  if [ -n "$files" ]; then
    found=1
    echo "LEAK: pattern '$1' found in:"
    echo "$files" | sed 's/^/  /'
  fi
}

for p in '-dev' 'localhost' 'pk_test_'; do
  check "$p"
done
for p in "$@"; do
  check "$p"
done

if [ "$found" -ne 0 ]; then
  echo "FAIL: dev leakage found in $dist" >&2
  exit 1
fi
echo "OK: no dev leakage found in $dist"
exit 0
