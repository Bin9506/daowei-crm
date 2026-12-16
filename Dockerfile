# 基础镜像可替换：国内 NAS 用 docker.m.daocloud.io，海外用默认 docker.io
ARG BASE_IMAGE=node:22-bookworm-slim

# 构建阶段：带编译链，万一 better-sqlite3 没有对应平台的预编译包也能编出来
FROM ${BASE_IMAGE} AS builder
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev
COPY adapter ./adapter
COPY init ./init
COPY src ./src
COPY public ./public
COPY schema.sql seed.sql server.js ./

# 运行阶段：只留运行时
FROM ${BASE_IMAGE}
ENV NODE_ENV=production TZ=Asia/Shanghai
RUN apt-get update && apt-get install -y --no-install-recommends tzdata \
    && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /data /backups
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/adapter ./adapter
COPY --from=builder /app/init ./init
COPY --from=builder /app/src ./src
COPY --from=builder /app/public ./public
COPY --from=builder /app/schema.sql ./schema.sql
COPY --from=builder /app/seed.sql ./seed.sql
COPY --from=builder /app/server.js ./server.js
COPY --from=builder /app/package.json ./package.json
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node", "server.js"]