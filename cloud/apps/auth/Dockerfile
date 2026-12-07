FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS dependencies
WORKDIR /app/cloud
COPY cloud/package.json cloud/pnpm-lock.yaml cloud/pnpm-workspace.yaml ./
COPY cloud/patches patches
COPY cloud/apps/auth/package.json apps/auth/package.json
RUN npm install --prefix /opt/pnpm --ignore-scripts --no-audit --no-fund "$(node -p 'require("./package.json").packageManager.split("+")[0]')" \
  && npm audit signatures --prefix /opt/pnpm \
  && npm rebuild --prefix /opt/pnpm pnpm
RUN /opt/pnpm/node_modules/.bin/pnpm install --prod --frozen-lockfile --filter @tavro-cloud/auth...

FROM node:24.22.2-alpine@sha256:8a32c8cf649a49915a66e81e7a609223c708d0adabf288ee3f4077d765542f85 AS runtime
ENV NODE_ENV=production PORT=8080 AUTH_BIND_HOST=0.0.0.0 AUTH_DATABASE_PATH=/var/lib/tavro-auth/auth.sqlite
WORKDIR /app/cloud/apps/auth
RUN apk upgrade --no-cache \
  && mkdir -p /var/lib/tavro-auth \
  && chown node:node /var/lib/tavro-auth \
  && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
  && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg
COPY --from=dependencies /app/cloud/node_modules /app/cloud/node_modules
COPY --from=dependencies /app/cloud/apps/auth/node_modules ./node_modules
COPY cloud/apps/auth/package.json ./package.json
COPY cloud/apps/auth/src ./src
COPY cloud/apps/auth/migrations ./migrations
COPY src/shared/product/tavro-cloud.json src/shared/product/product-mark.json /app/src/shared/product/
COPY LICENSE /app/LICENSE
USER node
EXPOSE 8080
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 CMD ["node", "src/healthcheck.mjs"]
CMD ["node", "src/server.mjs"]
