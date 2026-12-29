# Tutor-Dienst mit den beiden CLIs. Gebaut wird aus dem Hauptordner: docker build -f tutor/Dockerfile .
FROM node:24-slim AS bau
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npx esbuild src/tutor/main.ts src/tutor/ausgangmain.ts --bundle --platform=node --format=esm --packages=external --outdir=dist/tutor

FROM node:24-slim
ENV NODE_ENV=production TUTOR_DATA=/daten TUTOR_TMP=/tmp/tutor
# Die CLIs prüfen Zertifikate mit denen des Systems, im schlanken Image fehlen sie.
# hadolint ignore=DL3008
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY tutor/package.json tutor/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=bau /app/dist/tutor ./dist/tutor
COPY LICENSE ./
RUN mkdir /daten && chown node:node /daten
USER node
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8090) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "dist/tutor/main.js"]
