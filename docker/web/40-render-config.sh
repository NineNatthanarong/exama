#!/bin/sh
# Runs before nginx: turns environment variables into /tmp/config.js and the CSP header.
set -eu

fail() {
  echo "exama-web: $*" >&2
  exit 1
}

missing=
for name in API_KEY AUTH_DOMAIN PROJECT_ID APP_ID; do
  eval "value=\${REACT_APP_FIREBASE_$name:-}"
  [ -n "$value" ] || missing="$missing REACT_APP_FIREBASE_$name"
done
[ -z "$missing" ] || fail "missing required variables:$missing"

# Real Firebase values never need other characters, so reject instead of escaping.
json=
for name in \
  REACT_APP_FIREBASE_API_KEY \
  REACT_APP_FIREBASE_AUTH_DOMAIN \
  REACT_APP_FIREBASE_PROJECT_ID \
  REACT_APP_FIREBASE_STORAGE_BUCKET \
  REACT_APP_FIREBASE_MESSAGING_SENDER_ID \
  REACT_APP_FIREBASE_APP_ID \
  REACT_APP_EMULATOR_HOST
do
  eval "value=\${$name:-}"
  case "$value" in
    *[!A-Za-z0-9._:/-]*) fail "$name contains a character that is not allowed" ;;
  esac
  json="$json${json:+,}\"$name\":\"$value\""
done

connect="'self' https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com"
emulator=${REACT_APP_EMULATOR_HOST:-}
if [ -n "$emulator" ]; then
  case "$emulator" in
    *[!A-Za-z0-9.-]*) fail "REACT_APP_EMULATOR_HOST must be a hostname without a port" ;;
  esac
  connect="$connect http://$emulator:9099 http://$emulator:8080 ws://$emulator:8080"
fi

echo "window.__ENV__ = {$json};" > /tmp/config.js
echo "add_header Content-Security-Policy \"default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src $connect; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'\" always;" > /tmp/csp.conf
