# Builds the two images RepSheet ships: `api`, the Rust server, and `webapp`,
# the static front end served by nginx, which also proxies /api/ to the server.

# renovate: datasource=crate depName=cargo-chef
ARG CARGO_CHEF_VERSION=0.1.78

FROM rust:1.100.1-alpine3.24@sha256:18f976945a72e7862f00f6aa3b3c96e4abb0db4316dbb098498b0eb1b936c915 AS chef
ARG CARGO_CHEF_VERSION
RUN cargo install cargo-chef --locked --version "${CARGO_CHEF_VERSION}"
WORKDIR /usr/local/src/repsheet

FROM chef AS planner
COPY Cargo.toml Cargo.lock ./
COPY repsheet-api/ repsheet-api/
RUN cargo chef prepare --recipe-path recipe.json

# The recipe ignores the package version, so a release bump keeps the cooked
# dependency layer cached.
FROM chef AS api-builder
COPY --from=planner /usr/local/src/repsheet/recipe.json recipe.json
RUN cargo chef cook --release --locked --recipe-path recipe.json
COPY Cargo.toml Cargo.lock ./
COPY repsheet-api/ repsheet-api/
RUN cargo build --release --locked --bin repsheet-api

FROM node:26.14.0-alpine3.24@sha256:0b8e30cad39525bc7475b098af04fae90f37a981945a51bc129288087ec9129f AS webapp-builder
WORKDIR /usr/local/src/repsheet
COPY repsheet-webapp/package.json repsheet-webapp/package-lock.json ./
RUN npm ci
COPY repsheet-webapp/ ./
RUN npm run build

# musl links statically: the binary needs no libc, only the CA roots and the
# nonroot user (65532) the distroless image provides.
FROM gcr.io/distroless/static-debian13:nonroot@sha256:8ce6dd87e9823c5b48dcfb2c8604714ccb351ce59607327bcc4957448da279b5 AS api
COPY --from=api-builder /usr/local/src/repsheet/target/release/repsheet-api /usr/local/bin/repsheet-api
USER 65532:65532
EXPOSE 3000
HEALTHCHECK CMD ["/usr/local/bin/repsheet-api", "healthcheck"]
ENTRYPOINT ["/usr/local/bin/repsheet-api"]
CMD ["serve"]

FROM nginx:1.31.11-alpine3.24@sha256:05bbdd396baa23e1a0d84ea5d8794b5fc2ff3f1039570159041fd859d7fec96e AS webapp
# The base ships busybox, openssl and libxml2 revisions with HIGH CVEs that fail the Trivy image
# scan; these upgrades pull in the fixed ones. Alpine keeps only the latest revision, so a stale pin
# breaks the build: Renovate moves each one, and the repology repo must follow the base's Alpine release.
RUN apk add --no-cache \
        # renovate: datasource=repology depName=alpine_3_24/busybox versioning=loose
        busybox=1.37.0-r32 \
        # renovate: datasource=repology depName=alpine_3_24/busybox-binsh versioning=loose
        busybox-binsh=1.37.0-r32 \
        # renovate: datasource=repology depName=alpine_3_24/libcrypto3 versioning=loose
        libcrypto3=3.5.10-r0 \
        # renovate: datasource=repology depName=alpine_3_24/libssl3 versioning=loose
        libssl3=3.5.10-r0 \
        # renovate: datasource=repology depName=alpine_3_24/libxml2 versioning=loose
        libxml2=2.13.9-r5 \
        # renovate: datasource=repology depName=alpine_3_24/ssl_client versioning=loose
        ssl_client=1.37.0-r32 \
    && addgroup -g 65532 -S repsheet \
    && adduser -u 65532 -S -D -H -h /nonexistent -s /sbin/nologin -G repsheet repsheet \
    && rm /etc/nginx/conf.d/default.conf
COPY repsheet-webapp/nginx/nginx.conf /etc/nginx/nginx.conf
COPY repsheet-webapp/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=webapp-builder /usr/local/src/repsheet/dist /usr/share/nginx/html
# The entrypoint renders the templates there: /etc stays root-owned.
ENV API_HOST=api:3000 \
    NGINX_ENVSUBST_OUTPUT_DIR=/tmp
USER 65532:65532
EXPOSE 8080
HEALTHCHECK CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/healthz"]
