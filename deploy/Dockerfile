# 게임 서버 이미지. 서버는 server/ 와 src/shared/ 의 TypeScript 를 Node 24 로 그대로 실행하고,
# 바깥 패키지는 ws 하나만 쓴다. 붐힐 에셋은 들어가지 않는다(서버에는 필요 없음).
ARG NODE_IMAGE=node:24-slim
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

FROM ${NODE_IMAGE}
ENV NODE_ENV=production PORT=8787 DB_FILE=/data/game.db
WORKDIR /app
COPY --from=deps /app/node_modules/ws ./node_modules/ws
COPY package.json ./
COPY server ./server
COPY src/shared ./src/shared
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8787) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["node", "server/main.ts"]
