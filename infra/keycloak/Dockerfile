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
RUN /opt/keycloak/bin/kc.sh build

# sqlite-libs: stock Keycloak 26.8.2 ships 3.34.1-11.el9_8 (CVE-2026-119373,
# -119379, -119586), and its image has no package manager. Upgrade it in a
# copy of the image's root with UBI 9's dnf; the final stage takes only the
# library and the package database, so Trivy sees the version that runs.
# The build asks for that exact build, so a newer one in UBI's repository
# changes nothing, and it fails if dnf changed any other package: the copied
# database would then list a version whose files are not in the image.
# Remove when a Keycloak image ships 3.34.1-12.el9_9 or later.
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS stock
FROM registry.access.redhat.com/ubi9/ubi@sha256:7e9e550cff08de263c70e4808b5d93d3cc9efd371e23e5ef2700919896696609 AS sqlite
COPY --from=stock / /mnt/rootfs
RUN rpm --root /mnt/rootfs -qa > /tmp/before \
    && dnf upgrade -y --installroot /mnt/rootfs --releasever 9 --setopt install_weak_deps=false --nodocs \
        sqlite-libs-3.34.1-12.el9_9 \
    && dnf clean all --installroot /mnt/rootfs \
    && test "$(rpm --root /mnt/rootfs -q sqlite-libs)" = sqlite-libs-3.34.1-12.el9_9.x86_64 \
    && rpm --root /mnt/rootfs -qa > /tmp/after \
    && sort -o /tmp/before /tmp/before && sort -o /tmp/after /tmp/after \
    && comm -3 /tmp/before /tmp/after > /tmp/changed \
    && cat /tmp/changed \
    && ! grep -v -e '^[[:space:]]*sqlite-libs-' -e '^[[:space:]]*gpg-pubkey-' /tmp/changed

FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3
COPY --from=build /opt/keycloak/ /opt/keycloak/
COPY --from=sqlite /mnt/rootfs/usr/lib64/libsqlite3.so.0.8.6 /usr/lib64/libsqlite3.so.0.8.6
COPY --from=sqlite /mnt/rootfs/var/lib/rpm/ /var/lib/rpm/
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
