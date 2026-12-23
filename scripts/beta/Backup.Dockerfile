FROM node:24.19.0-bookworm-slim AS dependencies
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci --ignore-scripts
FROM postgres:18-bookworm
COPY --from=dependencies /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY --from=dependencies /app/node_modules ./node_modules
COPY package.json ./
COPY scripts/operations ./scripts/operations
COPY scripts/beta ./scripts/beta
COPY scripts/ci/database-baseline.json ./scripts/ci/database-baseline.json
COPY database/scripts ./database/scripts
USER postgres
ENTRYPOINT ["node", "scripts/beta/backup-run.js"]
