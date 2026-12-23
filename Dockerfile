# Exact Node release; pin reviewed image digests before an approved release.
FROM node:24.19.0-bookworm-slim AS build
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get install -y --no-install-recommends openssl ca-certificates && apt-get clean && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
RUN npm ci
COPY prisma.config.js ./
COPY database/prisma database/prisma
RUN npm run db:generate
COPY packages/shared/src packages/shared/src
COPY apps/api/src apps/api/src
COPY apps/web apps/web
RUN VITE_AUTH_MODE=api npm run build

FROM node:24.19.0-bookworm-slim AS runtime-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY packages/shared/package.json packages/shared/package.json
# Prisma's optional CLI peer is an operator dependency, not a runtime dependency.
RUN npm ci --omit=dev --omit=optional --workspace=@easyfinance/api --workspace=@easyfinance/shared --include-workspace-root=false && npm cache clean --force

# Separate operator artifact: no migration is run by either ordinary entrypoint.
FROM build AS migration
# The operator invokes Prisma with Node directly; package managers are not needed.
RUN rm -rf /usr/local/lib/node_modules/npm /opt/yarn-* && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg
USER node
ENTRYPOINT ["node", "node_modules/prisma/build/index.js"]
CMD ["migrate", "status"]

FROM node:24.19.0-bookworm-slim AS runtime
# Refresh distribution security fixes; npm/yarn are build/operator tools only.
# The runtime starts Node directly and never installs packages or migrates.
RUN apt-get update && apt-get upgrade -y --no-install-recommends && apt-get clean && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules/npm /opt/yarn-* && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/yarn /usr/local/bin/yarnpkg
WORKDIR /app
ENV NODE_ENV=production API_MODE=api API_HOST=0.0.0.0 SERVE_WEB=true EMAIL_PROVIDER=disabled EMAIL_SENDING_ENABLED=false
COPY --from=runtime-deps /app/node_modules ./node_modules
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/apps/api ./apps/api
COPY --from=build /app/apps/web/dist ./apps/web/dist
COPY --from=build /app/packages/shared ./packages/shared
COPY --from=build /app/database/generated ./database/generated
COPY database/scripts/safety.js ./database/scripts/safety.js
COPY scripts/beta/release-check.js scripts/beta/release-gate.js ./scripts/beta/
USER node
EXPOSE 3001
STOPSIGNAL SIGTERM
CMD ["node", "apps/api/src/server.js"]
