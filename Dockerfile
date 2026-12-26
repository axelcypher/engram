FROM node:24-alpine AS bau
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-alpine
ENV NODE_ENV=production MEDIA_DIR=/medien
WORKDIR /app
COPY --from=bau /app/node_modules ./node_modules
COPY --from=bau /app/dist ./dist
COPY package.json LICENSE ./
COPY migrations ./migrations
RUN mkdir /medien && chown node:node /medien
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "dist/server/main.js"]
