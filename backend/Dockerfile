# syntax=docker/dockerfile:1
# Production image of the VEYA API. Build from the repository root (the contract docs/api/openapi.yaml is packaged
# into the jar and served at /v3/api-docs):
#
#   docker build -f backend/Dockerfile --build-arg VEYA_REVISION=$(git rev-parse HEAD) -t veya-api .
#
# Tests are not run here: they need Docker (Testcontainers) and run in CI (./mvnw verify) before an image is built.
# No secret is baked into the image; database passwords and the JWT key come from the environment at runtime.
#
# Stage 1 (build): Maven Wrapper on JDK 21. Dependencies are resolved in their own layer, so a code-only change
#                  reuses it (layer cache locally and in CI via the GitHub Actions cache); the Spring Boot jar is then
#                  split into layers.
# Stage 2 (runtime): JRE 21 only, non-root user, layers ordered from least to most frequently changed.

FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /src/backend
COPY backend/.mvn .mvn
COPY backend/mvnw backend/pom.xml ./
COPY docs/api/openapi.yaml /src/docs/api/openapi.yaml
RUN sed -i 's/\r$//' mvnw .mvn/wrapper/maven-wrapper.properties \
    && (./mvnw -B -ntp -q dependency:go-offline -DexcludeReactor=true || true)
COPY backend/src src
# Quality gates and tests already ran in CI (stages 1-3); this stage only packages the verified sources.
RUN ./mvnw -B -ntp -DskipTests -Djacoco.skip=true package \
    && cp target/backend-*.jar /src/app.jar \
    && java -Djarmode=tools -jar /src/app.jar extract --layers --launcher --destination /src/extracted

FROM eclipse-temurin:21-jre-alpine
ARG VEYA_REVISION=unknown
ARG VEYA_CREATED=unknown
LABEL org.opencontainers.image.title="veya-api" \
      org.opencontainers.image.description="VEYA REST API (Spring Boot, Dynamic Plan Recovery)" \
      org.opencontainers.image.source="https://github.com/Atikin96/veya" \
      org.opencontainers.image.revision="${VEYA_REVISION}" \
      org.opencontainers.image.created="${VEYA_CREATED}"
# Security fixes of the base image's OS packages (the CI image scan fails on fixable HIGH/CRITICAL findings);
# DL3017 is ignored on purpose: upgrading is the remediation, versions are pinned by the base image tag.
# hadolint ignore=DL3017
RUN apk upgrade --no-cache \
    && addgroup -S veya && adduser -S -G veya -H veya
WORKDIR /app
COPY --from=build /src/extracted/dependencies/ ./
COPY --from=build /src/extracted/spring-boot-loader/ ./
COPY --from=build /src/extracted/snapshot-dependencies/ ./
COPY --from=build /src/extracted/application/ ./
USER veya
EXPOSE 8080
ENV SPRING_PROFILES_ACTIVE=prod \
    VEYA_REVISION=${VEYA_REVISION} \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
# Readiness = application context started, Flyway migrations applied and the database reachable (US-32, NFR-17).
HEALTHCHECK --interval=15s --timeout=5s --start-period=60s --retries=5 \
    CMD wget -qO- http://127.0.0.1:8080/actuator/health/not-a-probe | grep -q '"UP"' || exit 1
ENTRYPOINT ["java", "org.springframework.boot.loader.launch.JarLauncher"]
