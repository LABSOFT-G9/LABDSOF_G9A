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

# sqlite-libs: stock Keycloak 26.8.2 ships 3.34.1-11.el9_8 (CVE-2026-119373,
# -119379, -119586), and its image has no package manager. Upgrade it in a
# copy of the image's root with UBI 9's dnf; the final stage takes only the
# library and the package database, so Trivy sees the version that runs.
# 3.34.1-12.el9_9 fixed them; UBI's repository keeps only the newest build, so
# the pin is 3.34.1-13.el9_9 (checked 2026-12-23: -12 is gone on x86_64 and
# aarch64). The build asks for that exact build, so a newer one in UBI's
# repository changes nothing until the pin moves, and the build fails once the
# repository drops it: then move the pin to the newest build. It also fails if
# dnf changed any other package: the copied database would then list a version
# whose files are not in the image. The check names no architecture, so the
# image builds on arm64 hosts (Apple silicon) too.
# Remove when a Keycloak image ships 3.34.1-12.el9_9 or later.
FROM quay.io/keycloak/keycloak:26.8.2@sha256:7e66a96e4739239070aeaf72e4c5decf0f7f682cfc725b9f7ea2b336eaba38b3 AS stock
FROM registry.access.redhat.com/ubi9/ubi@sha256:7e9e550cff08de263c70e4808b5d93d3cc9efd371e23e5ef2700919896696609 AS sqlite
COPY --from=stock / /mnt/rootfs
RUN rpm --root /mnt/rootfs -qa > /tmp/before \
    && dnf upgrade -y --installroot /mnt/rootfs --releasever 9 --setopt install_weak_deps=false --nodocs \
        sqlite-libs-3.34.1-13.el9_9 \
    && dnf clean all --installroot /mnt/rootfs \
    && test "$(rpm --root /mnt/rootfs -q --qf '%{VERSION}-%{RELEASE}' sqlite-libs)" = 3.34.1-13.el9_9 \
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
