# 高校体测管理系统 · 生产镜像
# 目标平台：linux/arm64（华为鲲鹏）与 linux/amd64 均可构建
#
# 三个阶段：
#   deps     → 只装依赖，利用层缓存
#   builder  → 生成 Prisma Client 并 next build
#   runner   → 只带运行必需文件，非 root 运行
#   migrator → 保留 prisma CLI，用于执行数据库迁移（一次性任务）

ARG NODE_IMAGE=node:22-alpine

# ─────────────────────────── 依赖 ───────────────────────────
FROM ${NODE_IMAGE} AS deps
WORKDIR /app

# 国内构建走镜像，避免 npm 拉包超时
ARG NPM_REGISTRY=https://registry.npmmirror.com
# Prisma 引擎二进制同样走镜像，否则 arm64 上大概率下载失败
ARG PRISMA_MIRROR=https://registry.npmmirror.com/-/binary/prisma

ENV PRISMA_ENGINES_MIRROR=${PRISMA_MIRROR} \
    NEXT_TELEMETRY_DISABLED=1

COPY package.json package-lock.json ./
RUN npm ci --registry=${NPM_REGISTRY} --no-audit --no-fund

# ─────────────────────────── 构建 ───────────────────────────
FROM ${NODE_IMAGE} AS builder
WORKDIR /app

ARG PRISMA_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV PRISMA_ENGINES_MIRROR=${PRISMA_MIRROR} \
    NEXT_TELEMETRY_DISABLED=1

# NEXT_PUBLIC_* 是**构建期内联**进浏览器包的，运行时再改环境变量无效。
# 所以健美操姿态资源的地址必须在这里以 build arg 形式传入。
ARG NEXT_PUBLIC_POSE_ASSET_BASE_URL=
ARG NEXT_PUBLIC_POSE_ASSET_VERSION=1.1.1
ARG NEXT_PUBLIC_POSE_MODEL=lite
ARG NEXT_PUBLIC_POSE_DELEGATE=GPU
ARG NEXT_PUBLIC_POSE_INFER_FPS=15
ENV NEXT_PUBLIC_POSE_ASSET_BASE_URL=${NEXT_PUBLIC_POSE_ASSET_BASE_URL} \
    NEXT_PUBLIC_POSE_ASSET_VERSION=${NEXT_PUBLIC_POSE_ASSET_VERSION} \
    NEXT_PUBLIC_POSE_MODEL=${NEXT_PUBLIC_POSE_MODEL} \
    NEXT_PUBLIC_POSE_DELEGATE=${NEXT_PUBLIC_POSE_DELEGATE} \
    NEXT_PUBLIC_POSE_INFER_FPS=${NEXT_PUBLIC_POSE_INFER_FPS}

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# 生成与构建平台匹配的 Prisma 引擎（arm64 上会产出 linux-musl-arm64）
RUN npx prisma generate && npm run build

# ─────────────────────────── 迁移 / 初始化 ───────────────────────────
# 一次性任务：
#   docker compose run --rm migrate                                  → 执行迁移
#   docker compose run --rm migrate npx tsx prisma/seed.ts           → 初始化账号与演示数据
FROM ${NODE_IMAGE} AS migrator
WORKDIR /app
ARG PRISMA_MIRROR=https://registry.npmmirror.com/-/binary/prisma
ENV PRISMA_ENGINES_MIRROR=${PRISMA_MIRROR}
COPY --from=deps /app/node_modules ./node_modules
# Prisma Client 是在 builder 阶段生成的，deps 阶段没有，必须单独拷过来
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY package.json tsconfig.json ./
COPY prisma ./prisma
# seed 脚本会读取国标 JSON 与评分引擎，所以这两个目录也要带上
COPY src ./src
COPY data ./data
CMD ["npx", "prisma", "migrate", "deploy"]

# ─────────────────────────── 运行 ───────────────────────────
FROM ${NODE_IMAGE} AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0

RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

# standalone 产物已包含精简后的 node_modules
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# standalone 不包含 Prisma 引擎，单独补进来
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder --chown=nextjs:nodejs /app/node_modules/@prisma ./node_modules/@prisma

# 示范视频目录（compose 挂数据卷 media:/app/media）。
# 命名卷首次挂载时会继承镜像里这个目录的属主，所以必须在这里先建好并交给 nextjs。
RUN mkdir -p /app/media && chown nextjs:nodejs /app/media

USER nextjs
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
