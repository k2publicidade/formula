FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY --chown=node:node server.js ./
COPY --chown=node:node lib ./lib
COPY --chown=node:node public ./public
COPY --chown=node:node tools ./tools
RUN chown node:node /app
USER node
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3100 LIVE_PIX_ENABLED=false
EXPOSE 3100
CMD ["node", "server.js"]
