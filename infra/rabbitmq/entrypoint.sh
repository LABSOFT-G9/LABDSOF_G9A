#!/usr/bin/env bash
# Writes the broker definitions with the passwords from the environment, then
# starts RabbitMQ through the image's own entrypoint.
#
# Every password is required: a missing one stops the container, so the broker
# never starts with an empty or default password. Passwords are limited to
# characters that need no escaping in JSON or sed (the generated secrets are
# hex or base64), and are never printed.
set -euo pipefail

template=/etc/rabbitmq/bmc/definitions.template.json
target=/etc/rabbitmq/bmc/definitions.json

definitions="$(cat "$template")"
for name in RABBITMQ_ADMIN_PASSWORD ISSUE_BROKER_PASSWORD DISPATCH_BROKER_PASSWORD \
            NOTIFICATION_BROKER_PASSWORD AI_TRIAGE_BROKER_PASSWORD; do
  value="${!name:-}"
  if [[ -z "$value" ]]; then
    echo "bmc-entrypoint: $name is not set" >&2
    exit 1
  fi
  if [[ ! "$value" =~ ^[A-Za-z0-9._~+/=-]{16,128}$ ]]; then
    echo "bmc-entrypoint: $name must be 16 to 128 characters of A-Z a-z 0-9 . _ ~ + / = -" >&2
    exit 1
  fi
  definitions="${definitions//@${name}@/$value}"
done

umask 077
printf '%s\n' "$definitions" >"$target"
# The image's entrypoint drops to the rabbitmq user before starting the node.
if [[ "$(id -u)" == "0" ]]; then
  chown rabbitmq:rabbitmq "$target"
fi

exec docker-entrypoint.sh "$@"
