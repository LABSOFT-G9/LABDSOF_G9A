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

# Runtime stage (eclipse-temurin:25-jre, digest read 2026-11-15)
FROM eclipse-temurin:25-jre@sha256:a640968ae55027b322cedd5f8228b01a84baff0b9e9360e47601c6a111ba1699
WORKDIR /app
RUN useradd --system --no-create-home --uid 10001 app
COPY --from=build /app/services/issue/target/issue.jar ./issue.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/issue.jar"]
