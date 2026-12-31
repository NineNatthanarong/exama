#!/bin/sh
# Usage: docker/web/smoke-test.sh [image]   Checks the built image the way compose.yaml runs it.
set -eu
image=${1:-exama-web}
name=exama-web-smoke-$$
trap 'docker rm -f "$name" >/dev/null 2>&1 || true' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }
start() {
  docker run "$@" --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges \
    -e REACT_APP_FIREBASE_AUTH_DOMAIN=demo.test -e REACT_APP_FIREBASE_PROJECT_ID=demo-smoke "$image"
}

if out=$(start --rm 2>&1); then fail "started without required variables"; fi
echo "$out" | grep -q 'missing required variables: REACT_APP_FIREBASE_API_KEY REACT_APP_FIREBASE_APP_ID' || fail "unclear error: $out"
for bad in '"};alert(1)//' '</script>' 'a\b' 'a
b' '$x'; do
  if start --rm -e REACT_APP_FIREBASE_API_KEY="$bad" -e REACT_APP_FIREBASE_APP_ID=x >/dev/null 2>&1; then fail "accepted: $bad"; fi
done
if start --rm -e REACT_APP_FIREBASE_API_KEY=k -e REACT_APP_FIREBASE_APP_ID=x -e 'REACT_APP_EMULATOR_HOST=evil.test/' >/dev/null 2>&1; then
  fail "accepted an emulator host with a path"
fi

start -d --name "$name" -p 127.0.0.1::8080 -e REACT_APP_FIREBASE_API_KEY=smoke-key -e REACT_APP_FIREBASE_APP_ID=1:2:web:3 >/dev/null
url=http://$(docker port "$name" 8080/tcp)
curl -fsS --retry 10 --retry-connrefused --retry-all-errors --retry-delay 1 "$url/healthz" >/dev/null
[ "$(docker exec "$name" id -u)" != 0 ] || fail "runs as root"

asset=$(curl -fsS "$url/" | grep -oE '/static/js/main[^"]+\.js' | head -1)
[ -n "$asset" ] || fail "index.html has no main script"

# path, expected status, expected Cache-Control
check() {
  headers=$(curl -sS -o /dev/null -D - "$url$1" | tr -d '\r')
  echo "$headers" | head -1 | grep -q " $2" || fail "$1: expected $2, got $(echo "$headers" | head -1)"
  for header in Content-Security-Policy X-Content-Type-Options Referrer-Policy Permissions-Policy \
    Strict-Transport-Security Cross-Origin-Opener-Policy; do
    [ "$(echo "$headers" | grep -ci "^$header:")" = 1 ] || fail "$1: $header missing or repeated"
  done
  cache=$(echo "$headers" | sed -n 's/^Cache-Control: //p')
  [ "$cache" = "$3" ] || fail "$1: Cache-Control is '$cache'"
  if echo "$headers" | grep -qiE 'nginx/[0-9]|localhost'; then fail "$1: leaks the version or an emulator origin"; fi
}
check / 200 no-cache
check /admin 200 no-cache
check /healthz 200 ''
check /config.js 200 no-store
check "$asset" 200 'public, max-age=31536000, immutable'
check /static/js/none.js 404 ''

curl -fsS "$url/config.js" | grep -q '"REACT_APP_FIREBASE_API_KEY":"smoke-key"' || fail "config.js has no values"
curl -sS -H 'Via: 1.1 proxy' -H 'Accept-Encoding: gzip' -o /dev/null -D - "$url$asset" | grep -qi '^Content-Encoding: gzip' || fail "no gzip"
echo "web smoke test passed"
