# Build stage (maven:3.9-eclipse-temurin-25, digest read 2026-11-15)
FROM maven:3.9-eclipse-temurin-25@sha256:93b8a14ea2f412782e4e842651273b4d903e35cc496284f178fbbe2d67d00976 AS build
WORKDIR /app
COPY pom.xml .
RUN mvn --batch-mode --no-transfer-progress dependency:go-offline
COPY src ./src
RUN mvn --batch-mode --no-transfer-progress package -DskipTests

# Runtime stage (eclipse-temurin:25-jre, digest read 2026-12-26)
FROM eclipse-temurin:25-jre@sha256:daac5882d913911e9e6a8636545b89fa774963a97a2f18f57825d288246ff15a
WORKDIR /app
# Apply Ubuntu security updates; remove Pebble, Ubuntu's service manager, which
# nothing here uses and whose Go library has HIGH CVEs (CVE-2026-97044 and others).
RUN apt-get update \
 && apt-get upgrade -y --no-install-recommends \
 && rm -rf /var/lib/apt/lists/* /usr/bin/pebble
RUN useradd --system --no-create-home --uid 10001 app
COPY --from=build /app/target/calendar-sim.jar ./calendar-sim.jar
USER 10001
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/calendar-sim.jar"]
