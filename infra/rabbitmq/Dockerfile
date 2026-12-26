# RabbitMQ for BMC (ADR-003): the stock image with the management plugin and
# the topology baked in. The deploy copies only compose.yaml to the host, so
# the definitions travel in the image, which is built, scanned and signed like
# the services (.github/services.json).
#
# rabbitmq:4.4-management (4.4.2), digest read 2026-12-26: the same pin as the
# messaging starter's tests.
FROM rabbitmq:4.4-management@sha256:55a4d0c7057da93a9888eaba861745a673c863b6fd161e2bb01f0de4802c1df5
# Apply Ubuntu security updates; remove Pebble, Ubuntu's service manager, which
# nothing here uses and whose Go library has HIGH CVEs (CVE-2026-97044 and others).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* /usr/bin/pebble
# Exchanges, queues, dead-letter queues, bindings, users and permissions,
# without passwords: the entrypoint fills them from the environment at start.
COPY definitions.json /etc/rabbitmq/bmc/definitions.template.json
COPY rabbitmq.conf /etc/rabbitmq/conf.d/90-bmc.conf
# Executable in Git (mode 755); a plain COPY keeps the mode, also without BuildKit.
COPY entrypoint.sh /usr/local/bin/bmc-entrypoint.sh
EXPOSE 5672 15672
ENTRYPOINT ["/usr/local/bin/bmc-entrypoint.sh"]
CMD ["rabbitmq-server"]
