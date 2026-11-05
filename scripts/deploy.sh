#!/usr/bin/env bash
# 一键部署到华为云
#
# 顺序很重要：
#   1. 本地类型检查（有问题就别浪费一次构建）
#   2. 打包上传（排除 public/pose，姿态资源单独同步）
#   3. 同步姿态资源到 /opt/fitness-class/pose-assets（由 nginx 直接发）
#   4. 清空远端代码目录再解包（tar 只覆盖不删除，旧文件会残留成幽灵页面）
#   5. 先跑迁移，再重启应用（否则新代码访问不存在的表会 500）
#   6. 强制重建容器（compose 有时只 start 旧容器）
#   7. 健康检查
set -euo pipefail

HOST="${HOST:-huawei}"
REMOTE_DIR="/opt/fitness-class"
# 姿态模型与 wasm 约 48MB（含预压缩副本），不放 public/ 随镜像走，而是由 nginx 直接发：
#   - 第 4 步会 rm -rf public，放里面每次部署都要重传
#   - 走镜像要 COPY 进产物，改资源就得重建镜像
#   - nginx 直发能加 gzip 和长缓存，还能独立升级
POSE_DIR="/opt/fitness-class/pose-assets"
LOCAL_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NODE="${NODE:-node}"

cd "$LOCAL_DIR"

echo "── 1/7 类型检查 ──"
"$NODE" node_modules/typescript/bin/tsc --noEmit

echo "── 2/7 打包 ──"
tar -czf /tmp/fc-src.tar.gz \
  --exclude=node_modules --exclude=.next --exclude=.git \
  --exclude=docs --exclude=ref --exclude=.workbuddy-ai --exclude=backups \
  --exclude=format-failures.txt --exclude=.shots --exclude=.tmp-fonts \
  --exclude='.env' --exclude='.env.production' --exclude=tsconfig.tsbuildinfo \
  --exclude=public/pose \
  --exclude=.tmp-cam --exclude='scripts/.fake-cam.y4m' \
  --exclude='scripts/.visual-*.png' \
  --exclude='scripts/.login-*.png' \
  .
scp -q -o BatchMode=yes /tmp/fc-src.tar.gz "$HOST:$REMOTE_DIR/src.tar.gz"
scp -q -o BatchMode=yes scripts/apply-migrations.sh "$HOST:$REMOTE_DIR/apply-migrations.sh"
echo "上传完成（$(du -h /tmp/fc-src.tar.gz | cut -f1)）"

echo "── 3/7 同步姿态资源 ──"
if [ -d public/pose ]; then
  ssh -o BatchMode=yes "$HOST" "mkdir -p $POSE_DIR"
  # 不带 --delete：旧版本目录留着，正在训练的学生不会因为升级而断流
  if command -v rsync >/dev/null 2>&1; then
    rsync -az public/pose/ "$HOST:$POSE_DIR/"
  else
    # Git Bash 通常没有 rsync，退回 scp（全量覆盖，不会删多余文件）
    scp -qr -o BatchMode=yes public/pose/. "$HOST:$POSE_DIR/"
  fi
  echo "已同步到 $POSE_DIR（$(du -sh public/pose | cut -f1)）"
else
  echo "跳过：本地没有 public/pose，先跑 npm run pose:assets"
fi

echo "── 4/7 解包 ──"
# deploy/nginx-pose.conf 顺带复制到固定路径，站点的 include 不受 deploy/ 目录变动影响。
# 只在内容变化时才覆盖并提示——nginx 不 reload 的话配置不会生效，
# 但自动 reload 生产 nginx 风险太大，交给人确认。
ssh -o BatchMode=yes "$HOST" "cd $REMOTE_DIR && rm -rf src prisma scripts data public && tar -xzf src.tar.gz && rm src.tar.gz && if [ -f deploy/nginx-pose.conf ]; then if ! cmp -s deploy/nginx-pose.conf nginx-pose.conf; then cp deploy/nginx-pose.conf nginx-pose.conf; echo '⚠ nginx-pose.conf 已更新，请手动执行：nginx -t && systemctl reload nginx'; fi; fi"

echo "── 5/7 数据库迁移 ──"
ssh -o BatchMode=yes "$HOST" "cd $REMOTE_DIR && bash apply-migrations.sh"

echo "── 6/7 构建并重启 ──"
ssh -o BatchMode=yes "$HOST" "cd $REMOTE_DIR && docker compose -f docker-compose.prod.yml --env-file .env.production build app 2>&1 | tail -2 && docker compose -f docker-compose.prod.yml --env-file .env.production up -d --force-recreate app 2>&1 | tail -1"

echo "── 7/7 健康检查 ──"
sleep 12
ssh -o BatchMode=yes "$HOST" "docker compose -f $REMOTE_DIR/docker-compose.prod.yml --env-file $REMOTE_DIR/.env.production ps --format '{{.Name}} {{.Status}}'; curl -s -o /dev/null -w 'tice → %{http_code}\n' -m 20 https://tice.chaina1.com/login"
# 姿态资源单独验：既要能取到，也要确认 gzip 和缓存头生效。
# 失败通常是 nginx 还没 include /opt/fitness-class/nginx-pose.conf，见 docs/健美操AI识别.md 第五节
ssh -o BatchMode=yes "$HOST" "curl -sI -H 'Accept-Encoding: gzip' -m 20 https://tice.chaina1.com/pose/v1.1.1/models/pose_landmarker_lite.task | grep -Ei 'HTTP/|content-encoding|content-type|cache-control' || echo 'pose 资源不可达：检查 nginx 是否已 include /opt/fitness-class/nginx-pose.conf'"

echo "部署完成"
