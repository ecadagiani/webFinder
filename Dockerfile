FROM node:26-trixie-slim AS base
# The fonts cover the main character sets: FreeFont for the alphabets (Latin, Cyrillic, Greek,
# Arabic, Hebrew, Thai, Indic), WenQuanYi for Chinese, Japanese and Korean
RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        chromium \
        fonts-freefont-ttf \
        fonts-liberation \
        fonts-wqy-zenhei \
    && rm -rf /var/lib/apt/lists/*
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium
WORKDIR /app


# A virtual screen, for a browser that is not headless
FROM base AS display
RUN apt-get update \
    && apt-get install -y --no-install-recommends xauth xvfb \
    && rm -rf /var/lib/apt/lists/*
COPY docker/with-display.sh /usr/local/bin/with-display


FROM display AS dev
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY src ./src
USER node
CMD ["with-display", "npm", "run", "start:dev"]


FROM base AS dependencies
COPY package.json package-lock.json .npmrc ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev


FROM display AS headful
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY src ./src
USER node
CMD ["with-display", "node", "src/app.ts"]


FROM base AS headless
ENV NODE_ENV=production
COPY --from=dependencies /app/node_modules ./node_modules
COPY src ./src
USER node
CMD ["node", "src/app.ts"]
