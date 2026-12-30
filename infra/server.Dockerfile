FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/server/package.json apps/server/
RUN npm ci --workspace apps/server --ignore-scripts --no-audit --no-fund
COPY apps/server apps/server
RUN npm run build --workspace apps/server

FROM build AS production-files
RUN npm prune --omit=dev --workspace apps/server --ignore-scripts --no-audit --no-fund

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app/apps/server
COPY --from=production-files /app/node_modules /app/node_modules
COPY --from=production-files /app/apps/server/package.json ./
COPY --from=production-files /app/apps/server/dist ./dist
COPY --from=production-files /app/apps/server/migrations ./migrations
# For the volume with the rate limit secret. See main.migrate.ts.
RUN install -d -o node -g node -m 700 /secrets
USER node
CMD ["node", "dist/main.api.js"]
