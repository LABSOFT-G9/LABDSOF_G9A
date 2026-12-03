# Keycloak for BMC (ADR-005): the stock image, built for MySQL and the /auth
# path, with the realm `bmc` baked in. The deploy copies only compose.yaml to
# the host, so the realm file travels in the image, which is built, scanned and
# signed like the services (.github/services.json).
#
# quay.io/keycloak/keycloak:26.8.2, digest read 2026-11-24.

# Build stage: fix the build-time options, so the container starts with
# `start --optimized` (no re-augmentation at every start).
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS build
ENV KC_DB=mysql \
    KC_HTTP_RELATIVE_PATH=/auth \
    KC_HEALTH_ENABLED=true
# CVE-2026-102554: Keycloak 26.8.2 (and its nightly on 2026-11-30) bundles
# Guava 33.6.0; the fix is Guava 33.7.2. Its jar replaces the bundled one under
# the same file name, because Keycloak's startup index names that path (a new
# name fails `kc.sh build`); Trivy reads the version inside the jar. The
# checksum is Maven Central's (its .sha1 matched on 2026-12-03). Remove when
# Keycloak ships Guava 33.7.2 or later.
ADD --chown=1000:0 --checksum=sha256:b530942257fb935f8b2cfaa5f8eb5bd59c555fd8e8d01b8ce98912e077ea606c \
    https://repo1.maven.org/maven2/com/google/guava/guava/33.7.2-jre/guava-33.7.2-jre.jar \
    /opt/keycloak/lib/lib/main/com.google.guava.guava-33.6.0-jre.jar
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
COPY --from=build /opt/keycloak/ /opt/keycloak/
# The realm, without users and without secrets (placeholders are filled from
# the environment at import). Imported once: an existing realm is skipped.
COPY --chown=1000:0 realm/bmc-realm.json /opt/keycloak/data/import/bmc-realm.json
# Synthetic accounts, imported only when BMC_SEED_SYNTHETIC=true (entrypoint).
COPY --chown=1000:0 realm/bmc-users-0.json /opt/keycloak/synthetic/bmc-users-0.json
COPY --chown=1000:0 --chmod=0555 entrypoint.sh /opt/keycloak/bin/bmc-entrypoint.sh
USER 1000
EXPOSE 8080 9000
ENTRYPOINT ["/opt/keycloak/bin/bmc-entrypoint.sh"]
CMD ["start", "--optimized", "--import-realm"]
