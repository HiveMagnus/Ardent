# syntax=docker/dockerfile:1.7
# Build a reviewed runtime image, then export its native artifact. No model
# runtime or weights are installed. Repository root context; only public package inputs.
ARG NODE_IMAGE=node:24.22.3-slim@sha256:dc26ae92c9fb15cf6b1d63e20f0944b2efe0f115b20e00be48fb23fceb061c54
# No compiler toolchain: the only native addon, @photostructure/sqlite, ships
# prebuilt binaries, and install scripts stay off.
FROM ${NODE_IMAGE} AS builder
WORKDIR /opt/ardent-build
COPY . .
RUN npm ci --no-audit --no-fund --ignore-scripts \
    && npm run build \
    && mkdir -p /packages \
    && npm pack --ignore-scripts --pack-destination /packages \
    && npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
    && mkdir -p /opt/ardent/node_modules \
    && cp -a node_modules/. /opt/ardent/node_modules/ \
    && find /opt/ardent/node_modules -maxdepth 2 -type l -delete \
    && mkdir -p /opt/ardent/node_modules/@hivemagnus/ardent \
    && tar -xzf /packages/hivemagnus-ardent-*.tgz --strip-components=1 -C /opt/ardent/node_modules/@hivemagnus/ardent

FROM ${NODE_IMAGE} AS runtime
# Debian security fixes published after the pinned base image (the base digest
# lags them), then the package lists go. Native exports copy only the Node binary
# and the application, so these packages stay in the image.
RUN apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get -y upgrade --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*
# Native exports and the CLI run on node alone. Package managers are build-only
# tools; retaining their bundled dependencies would ship avoidable vulnerabilities.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
    /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
    /opt/yarn-* /usr/local/bin/yarn /usr/local/bin/yarnpkg
LABEL org.opencontainers.image.title="ardent" \
      org.opencontainers.image.description="Optional native Ardent runtime export; inference remains external" \
      org.opencontainers.image.source="https://github.com/HiveMagnus/Ardent" \
      org.opencontainers.image.licenses="Apache-2.0"
WORKDIR /opt/ardent
COPY --from=builder /opt/ardent/ ./
# Execute the native SQLite addon and the CLI against the final image's Node and glibc.
RUN node -e "const { DatabaseSync } = require('@photostructure/sqlite'); const db = new DatabaseSync(':memory:'); db.exec('CREATE TABLE proof (value TEXT)'); db.prepare('INSERT INTO proof VALUES (?)').run('synthetic'); if (db.prepare('SELECT value FROM proof').get().value !== 'synthetic') process.exit(1); db.close();" \
    && node /opt/ardent/node_modules/@hivemagnus/ardent/dist/cli.js --version
ENV NODE_ENV=production
USER node
ENTRYPOINT ["node", "/opt/ardent/node_modules/@hivemagnus/ardent/dist/cli.js"]
CMD ["help"]
