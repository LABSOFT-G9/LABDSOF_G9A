#!/usr/bin/env bash
# Fails unless every service of the running stack started and stays up
# (US-17-02). dev.yml runs it on the throwaway stack; it also works on a local
# stack (compose.yaml + compose.local.yaml). It only reads: nothing is started,
# stopped or changed.
#
#   1. every service in the Compose files has a running container, healthy
#      where the container has a health check;
#   2. it answers where it can be asked: /readyz on the Java services,
#      /health on ai-triage, the client's page, a broker connection for the
#      triage worker (it serves no HTTP);
#   3. no container restarts during a short watch (a crash loop looks
#      "running" between two restarts).
#
# Usage: scripts/check-stack.sh [service...]     default: every service
# Environment:
#   BMC_STACK_WAIT_SECONDS   default 600: how long to wait for 1 and 2
#   BMC_STACK_WATCH_SECONDS  default 20: how long to watch for restarts
#   COMPOSE_PROJECT_NAME     only for a stack started under another name
set -euo pipefail
cd "$(dirname "$0")/.."

WAIT="${BMC_STACK_WAIT_SECONDS:-600}"
WATCH="${BMC_STACK_WATCH_SECONDS:-20}"

compose() { docker compose -f compose.yaml -f compose.local.yaml "$@"; }

if [ "$#" -gt 0 ]; then
  services=("$@")
else
  # Not in a process substitution: a Compose error must stop the script.
  list=$(compose config --services)
  mapfile -t services <<<"$list"
fi
[ -n "${services[0]:-}" ] || { echo "FAIL: no services to check" >&2; exit 1; }

# The services' own images have no HTTP client, and their health ports are not
# published: ask from Mailpit's container, which is on the same network.
get() { compose exec -T mailpit wget -q -T 5 -O /dev/null "$1" </dev/null >/dev/null 2>&1; }

probe() {
  case "$1" in
    issue | dispatch | notification | calendar-sim) get "http://$1:8081/readyz" ;;
    ai-triage) get http://ai-triage:8080/health ;;
    client) compose exec -T client wget -q -T 5 -O /dev/null http://127.0.0.1/ </dev/null >/dev/null 2>&1 ;;
    ai-triage-worker)
      compose exec -T rabbitmq rabbitmqctl -q list_connections user </dev/null 2>/dev/null | grep -qx ai-triage
      ;;
    *) ;; # state and health check only
  esac
}

# "<id> <status> <health or none> <restarts>", or nothing without a container.
state() {
  local id
  id=$(compose ps --all --quiet "$1" 2>/dev/null | head -n 1)
  [ -n "$id" ] || return 0
  docker inspect "$id" | jq -r \
    '.[0] | "\(.Id) \(.State.Status) \(.State.Health.Status // "none") \(.RestartCount)"'
}

# Prints why the service is not ready; prints nothing when it is.
problem() {
  local id status health restarts
  read -r id status health restarts <<<"$(state "$1")" || true
  if [ -z "${id:-}" ]; then echo "no container"
  elif [ "$status" != running ]; then echo "$status after $restarts restarts"
  elif [ "$health" != none ] && [ "$health" != healthy ]; then echo "health check: $health"
  elif ! probe "$1"; then echo "running, but does not answer its readiness check"
  fi
}

deadline=$((SECONDS + WAIT))
while :; do
  failed=()
  for s in "${services[@]}"; do
    why=$(problem "$s")
    [ -z "$why" ] || failed+=("$s: $why")
  done
  [ "${#failed[@]}" -gt 0 ] || break
  if [ "$SECONDS" -ge "$deadline" ]; then
    printf 'FAIL: %s\n' "${failed[@]}" >&2
    exit 1
  fi
  sleep 5
done

declare -A before
for s in "${services[@]}"; do before[$s]=$(state "$s"); done
sleep "$WATCH"
bad=0
for s in "${services[@]}"; do
  now=$(state "$s")
  if [ "$now" != "${before[$s]}" ]; then
    echo "FAIL: $s did not stay up (before: ${before[$s]#* }; now: ${now#* })" >&2
    bad=1
  fi
done
[ "$bad" -eq 0 ] || exit 1
echo "All ${#services[@]} services are up and stayed up: ${services[*]}"
