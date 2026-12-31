#!/bin/bash
# Every check in docs/deploy.md, against the live sites. Run it after each deploy, and at most once an hour: it uses 55 of
# the 60 new requests an hour that a site allows one network. Takes about 11 minutes, because a plan must be 10 minutes
# old before a sweep may touch it. The quiet spell for the first check fits inside that wait.
# Usage: scripts/deploy-check.sh <spec repo folder>
set -uo pipefail
SPEC=$(cd "$1" && pwd); L=$(mktemp -d); failed=0
at() { node -p "JSON.parse(fs.readFileSync('origins.json')).live['$1']"; }
H=$(at site); P="riverside_hall larkspur_catering stagecraft_av"
report() { if [ "$1" = 0 ]; then echo "ok    $2"; else echo "FAIL  $2"; failed=1; fi; }
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
is() { [ "$1" = "$2" ]; report $? "$3 ($1)"; }

export HOLDFAST_TARGET=live
node --test --test-timeout=900000 --test-name-pattern='^real crash' scripts/live-check.mjs > "$L/crash" 2>&1 & crash=$!
echo "Chrome is being killed mid-booking. Now 7 quiet minutes, so that the database is asleep for the next check."; sleep 420
pids=(); for p in $P; do curl -s -o /dev/null -w '%{http_code} %{time_total}' "$(at $p)/mcp" -d "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"tools/call\",\"params\":{\"name\":\"list_options\",\"arguments\":{\"date\":\"2027-02-12\",\"sandbox\":\"$(uuidgen)\"}}}" > "$L/cold.$p" & pids+=($!); done; wait "${pids[@]}"
for p in $P; do read -r c t < "$L/cold.$p"; [ "$c" = 200 ] && node -e 'process.exit(process.argv[1] < 4 ? 0 : 1)' "$t"; report $? "first request after a quiet spell, $p: $t s, under 4 s"; done

is "$(code "$H/")" 200 "the page opens with no login"
is "$(code "$H/api/sweep")" 200 "the sweep answers"
is "$(code -X POST -H 'Origin: https://example.com' -d '{}' "$H/api/plans")" 403 "the plan record refuses another origin"
for f in plans.js plans-api.js config.json kit/sweep.js package.json vercel.json .env.local; do is "$(code "$H/$f")" 404 "server file hidden: Holdfast /$f"; done
for p in $P; do o=$(at $p)
  is "$(code "$o/api/purge")" 204 "purge, $p"
  is "$(code -X POST -H 'Origin: https://example.com' -d '{}' "$o/mcp")" 403 "another origin is refused, $p"
  for f in store.js config.js kit/partner.js package.json vercel.json .env.local; do is "$(code "$o/$f")" 404 "server file hidden: $p /$f"; done
  node vendor/agentify-website/scripts/check_partner.mjs "$o/$p" --origin "$H" > "$L/partner.$p" 2>&1; report $? "check_partner, $p"
done
stage1() { node "$SPEC/conformance/check_site.mjs" "$H/$1" > "$L/stage1$1" 2>&1 && grep -q '^Result: PASS' "$L/stage1$1"; }
stage1 "" & a=$!; stage1 "?confirm=window" & b=$!; wait $a; report $? "official Stage 1 check"; wait $b; report $? "official Stage 1 check, partner windows"

# Each site has its own limit, so the three contract checks don't get in each other's way.
pids=(); for p in $P; do node kit/check-contract.mjs "$(at $p)/mcp" --origin "$H" > "$L/contract.$p" 2>&1 & pids+=($!); done
i=0; for p in $P; do wait "${pids[$i]}"; report $? "contract check, $p: $(grep -aoE 'pass [0-9]+$' "$L/contract.$p")"; i=$((i+1)); done
node --test --test-timeout=90000 --test-name-pattern='^live|the site is down|takes the slot first|reply is lost|^silent, then|^one window and|after 1 of 3 confirms' scripts/live-check.mjs > "$L/live" 2>&1; report $? "live bookings, partner windows, every fault, closed and killed tabs: $(grep -aoE 'pass [0-9]+$' "$L/live")"
wait $crash; report $? "Chrome killed after 1 of 3 confirms, then the live sweep: $(grep -aoE 'pass [0-9]+$' "$L/crash")"
[ $failed = 0 ] || for f in "$L"/{crash,live,contract.*,partner.*,stage1*}; do grep -qaE "fail [1-9]|FAIL|✖" "$f" && { echo "--- $f"; tail -60 "$f"; }; done
echo "Not in this script: that Vercel lists the daily jobs. Full output: $L"; exit $failed
