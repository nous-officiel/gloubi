# syntax=docker/dockerfile:1
# Image unique : serveur + client buildé, servis sur le même port (2567).
FROM node:26-slim AS base
RUN npm install -g pnpm@12.28.0 && npm cache clean --force
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/shared/package.json packages/shared/
COPY packages/server/package.json packages/server/
COPY packages/client/package.json packages/client/

FROM base AS build
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production
RUN pnpm install --frozen-lockfile --prod && rm -rf /root/.local/share/pnpm
COPY tsconfig.base.json tsconfig.json plugins.config.json ./
COPY packages packages
COPY plugins plugins
COPY --from=build /app/packages/client/dist packages/client/dist
RUN mkdir -p /data && chown node:node /data
USER node
ARG GLOUBI_VERSION=dev
ENV GLOUBI_VERSION=$GLOUBI_VERSION \
    GLOUBI_DB=/data/gloubi.sqlite \
    PORT=2567
VOLUME /data
EXPOSE 2567
WORKDIR /app/packages/server
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+process.env.PORT+'/version').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# --no-experimental-webstorage : Babylon sonde localStorage au chargement, Node 26 avertit sinon.
CMD ["node", "--no-experimental-webstorage", "--import", "tsx", "src/main.ts"]
