# RabbitMQ for BMC (ADR-003): the stock image with the management plugin and
# the topology baked in. The deploy copies only compose.yaml to the host, so
# the definitions travel in the image, which is built, scanned and signed like
# the services (.github/services.json).
#
# rabbitmq:4.4-management (4.4.1), digest read 2026-11-24: the same pin as the
# messaging starter's tests.
FROM rabbitmq:4.4-management@sha256:61f90c401a5b5ed2486771973ea92ad66046471eacab9c9149f1a6e091c91677
# Exchanges, queues, dead-letter queues, bindings, users and permissions,
# without passwords: the entrypoint fills them from the environment at start.
COPY definitions.json /etc/rabbitmq/bmc/definitions.template.json
COPY rabbitmq.conf /etc/rabbitmq/conf.d/90-bmc.conf
# Executable in Git (mode 755); a plain COPY keeps the mode, also without BuildKit.
COPY entrypoint.sh /usr/local/bin/bmc-entrypoint.sh
EXPOSE 5672 15672
ENTRYPOINT ["/usr/local/bin/bmc-entrypoint.sh"]
CMD ["rabbitmq-server"]
