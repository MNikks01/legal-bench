# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:24-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter @legal-bench/api \
 && pnpm --filter @legal-bench/api build \
 && pnpm --filter @legal-bench/api deploy --prod --legacy /out \
 && rm -rf /out/src /out/test /out/load

FROM node:24-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out .
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --retries=3 CMD wget -qO- http://127.0.0.1:3000/healthz || exit 1
STOPSIGNAL SIGTERM
CMD ["node", "dist/server.js"]
