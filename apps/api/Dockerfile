# Builds the API and worker image (same image, different command). Build from the repository root:
#   docker build -f apps/api/Dockerfile -t infraops-api .
FROM node:22-bookworm-slim AS build
RUN corepack enable
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY packages/core/package.json packages/core/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter @infraops/api...
COPY packages/core packages/core
COPY apps/api apps/api
RUN pnpm --filter @infraops/core build \
 && pnpm --filter @infraops/api exec prisma generate \
 && pnpm --filter @infraops/api build \
 && pnpm --filter @infraops/api deploy --legacy --prod /out \
 && cp -r apps/api/dist apps/api/prisma apps/api/prisma.config.ts /out/ \
 && cd /out && ./node_modules/.bin/prisma generate --schema prisma/schema.prisma

FROM node:22-bookworm-slim
# Prisma's query engine needs OpenSSL to detect the right engine build.
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out /app
USER node
EXPOSE 4000
# Run with an init process (compose: init: true) so signals reach Node.
CMD ["node", "dist/main.js"]
