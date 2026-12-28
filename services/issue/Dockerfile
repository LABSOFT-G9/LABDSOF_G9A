# Built from the repository root, because it needs the shared messaging starter
# (platform/, ADR-003) and the event contracts (contracts/proto) next to the
# service:
#   docker build -f services/issue/Dockerfile .
# Dockerfile.dockerignore next to this file limits the context to those folders.

# Build stage (maven:3.9-eclipse-temurin-25, digest read 2026-11-15)
FROM maven:3.9-eclipse-temurin-25@sha256:93b8a14ea2f412782e4e842651273b4d903e35cc496284f178fbbe2d67d00976 AS build
WORKDIR /app
# The starter first, into the local Maven repository, where the service's build finds it.
COPY platform/bmc-messaging-spring-boot-starter/pom.xml platform/bmc-messaging-spring-boot-starter/
COPY platform/bmc-messaging-spring-boot-starter/src/main platform/bmc-messaging-spring-boot-starter/src/main
RUN mvn --batch-mode --no-transfer-progress -f platform/bmc-messaging-spring-boot-starter/pom.xml install -Dmaven.test.skip=true
COPY services/issue/pom.xml services/issue/
RUN mvn --batch-mode --no-transfer-progress -f services/issue/pom.xml dependency:go-offline
# The event contracts: the build generates the payloads' Java types from them.
COPY contracts/proto contracts/proto
COPY services/issue/src services/issue/src
RUN mvn --batch-mode --no-transfer-progress -f services/issue/pom.xml package -DskipTests

# Runtime stage (eclipse-temurin:25-jre, digest read 2026-12-26)
FROM eclipse-temurin:25-jre@sha256:daac5882d913911e9e6a8636545b89fa774963a97a2f18f57825d288246ff15a
WORKDIR /app
# Apply Ubuntu security updates; remove Pebble, Ubuntu's service manager, which
# nothing here uses and whose Go library has HIGH CVEs (CVE-2026-97044 and others).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* /usr/bin/pebble
RUN useradd --system --no-create-home --uid 10001 app
COPY --from=build /app/services/issue/target/issue.jar ./issue.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/issue.jar"]
