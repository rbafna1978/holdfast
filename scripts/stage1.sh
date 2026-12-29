#!/bin/bash
# The official Stage 1 check on the locally served page, in both confirm modes. Usage: scripts/stage1.sh <spec repo folder>
set -euo pipefail
node scripts/dev.mjs & server=$!; trap 'kill $server' EXIT
curl -sf --retry 20 --retry-delay 1 --retry-connrefused -o /dev/null http://127.0.0.1:8080/
check=$(cd "$1" && pwd)/conformance/check_site.mjs
one() { # Without Chrome the checker looks only at files, so make sure that the page itself was checked.
  local out; out=$(node "$check" "http://127.0.0.1:8080/$1" --local-site 2>&1) || { echo "$out"; return 1; }
  echo "$out"; grep -q 'PASS .*page.partner' <<<"$out" && grep -q '^Result: PASS' <<<"$out"
}
one "" & a=$!; one "?confirm=window" & b=$!
wait $a; wait $b
