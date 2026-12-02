# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS base
WORKDIR /app

FROM base AS dependencies
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --include=dev

FROM dependencies AS production-dependencies
RUN --mount=type=cache,target=/root/.npm npm prune --omit=dev

FROM dependencies AS build
# List the shared modules imported by the client and Vite config to keep runtime entry points out of the bundle cache key.
COPY index.html tsconfig.json vite.config.ts ./
COPY approval.mjs cast-body.mjs cast.mjs embeds.mjs fname-utils.mjs gifs.mjs joined.mjs legal.mjs \
     link-embeds.mjs mobile-approval.mjs mobile-proof.mjs modern-sdk.mjs node-config.mjs node-status.mjs \
     origin.mjs page-metadata.mjs pro-subscription.mjs profile-counts.mjs profile-fields.mjs profile-location.mjs \
     proxy.mjs push-proof.mjs replacement.mjs routing.mjs session-store.mjs uploads.mjs \
     x-post-embeds.mjs x-post-url.mjs youtube-url.mjs ./
COPY feed/api.mjs feed/enrollment.mjs feed/notifications.mjs feed/protocol.mjs feed/push.mjs feed/store.mjs ./feed/
COPY src ./src
COPY public ./public
RUN ./node_modules/.bin/vite build

# Keep the type check from npm run build, including tests, after bundling so test-only edits reuse dist.
COPY ./*.mjs ./
COPY feed ./feed
COPY test ./test
RUN ./node_modules/.bin/tsc -b

FROM base AS runtime

ENV NODE_ENV=production \
    KITE_HOST=0.0.0.0 \
    PORT=3000 \
    KITE_SESSION_DIR=/data/sessions

RUN mkdir -p /data/sessions \
    && chown -R node:node /data \
    && chmod 700 /data/sessions

# The Node image's node user and group are both 1000. Linked layers use numeric ownership.
COPY --link --from=production-dependencies --chown=1000:1000 /app/node_modules ./node_modules
COPY --link --from=build --chown=1000:1000 /app/dist ./dist
COPY --link --chown=1000:1000 package.json ./*.mjs ./
COPY --link --chown=1000:1000 feed ./feed
COPY --link --chown=1000:1000 data ./data

USER node
EXPOSE 3000
CMD ["node", "server.mjs"]
