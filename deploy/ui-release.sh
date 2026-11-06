#!/usr/bin/env bash
# 全站 UI 重构发布脚本（在服务器 /opt/fitness-class 下以 root 执行）
#   bash ui-release.sh ui-YYYYMMDD-HHMMSS
# 发布包 <id>.tar.gz 含 src/ public/（不含 pose）package.json package-lock.json tailwind.config.ts。
# 与 login-* 发布的区别：本次删除过文件，所以 src/ 与 public/ 整体替换而不是覆盖解包，
# 避免旧文件残留（tar 只覆盖不删除，见 .workbuddy-ai 设计备忘「部署踩的大坑」）。
set -euo pipefail
release_id="${1:?release id required}"
[[ "$release_id" =~ ^ui-[0-9]{8}-[0-9]{6}$ ]] || exit 2
app_dir=/opt/fitness-class
archive="$app_dir/$release_id.tar.gz"
stage="$app_dir/.release-builds/$release_id"
backup_dir="$app_dir/backups/$release_id"
cd "$app_dir"
[[ "$(pwd -P)" = /opt/fitness-class ]] || exit 2
[[ -f "$archive" ]] || { echo "missing $archive"; exit 2; }
umask 077
mkdir -p "$stage" "$backup_dir"

# ── 1. 备份：镜像、源码、数据库 ──
old_image="$(docker inspect fitness-class-app-1 --format '{{.Image}}')"
printf '%s\n' "$old_image" > "$backup_dir/image-id.txt"
docker image tag "$old_image" "fitness-class-app:$release_id-rollback"
tar -czf "$backup_dir/source.tar.gz" src public package.json package-lock.json tailwind.config.ts
db_user="$(sed -n 's/^POSTGRES_USER=//p' .env.production | tr -d '\r"')"
db_name="$(sed -n 's/^POSTGRES_DB=//p' .env.production | tr -d '\r"')"
docker exec fitness-class-db-1 pg_dump -U "${db_user:-fitness}" -d "${db_name:-fitness}" --no-owner --no-privileges | gzip > "$backup_dir/database.sql.gz"
gzip -t "$backup_dir/source.tar.gz" "$backup_dir/database.sql.gz"
echo "BACKUP_READY=$backup_dir"

cat > "$backup_dir/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
# 还原发布前的源码与镜像；数据库保持当前数据（本次发布没有结构变更）
set -euo pipefail
backup_dir="$(cd "$(dirname "$0")" && pwd -P)"
[[ "$backup_dir" == /opt/fitness-class/backups/ui-* ]] || exit 2
cd /opt/fitness-class
[[ "$(pwd -P)" = /opt/fitness-class ]] || exit 2
stamp="$(date +%s)-$$"
mv src "$backup_dir/failed-src-$stamp"
mv public "$backup_dir/failed-public-$stamp"
tar -xzf "$backup_dir/source.tar.gz"
docker image tag "$(cat "$backup_dir/image-id.txt")" fitness-class-app:latest
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-deps --force-recreate app
ROLLBACK
chmod 700 "$backup_dir/rollback.sh"

available_kb="$(df -Pk / | awk 'NR==2 {print $4}')"
(( available_kb > 2500000 )) || { echo 'Insufficient build space'; exit 1; }

# ── 2. 在干净的构建目录里构建，不碰线上目录 ──
tar -cf - Dockerfile .dockerignore next.config.ts next-env.d.ts postcss.config.mjs tsconfig.json prisma data | tar -xf - -C "$stage"
tar -xzf "$archive" -C "$stage"
cat > "$stage/build.override.yml" <<OVERRIDE
services:
  app:
    build:
      context: $stage
OVERRIDE
echo "BUILD_STARTED=$release_id"
docker compose -f "$app_dir/docker-compose.prod.yml" -f "$stage/build.override.yml" --env-file "$app_dir/.env.production" build app > "$backup_dir/build.log" 2>&1 || { tail -70 "$backup_dir/build.log"; exit 1; }
echo "BUILD_PASSED=$release_id"

# ── 3. 切换：整体替换 src/ public/，失败自动回滚 ──
trap 'rc=$?; echo "RELEASE_FAILED: rolling back app"; bash "$backup_dir/rollback.sh"; exit "$rc"' ERR
mv src "$backup_dir/replaced-src"
mv public "$backup_dir/replaced-public"
tar -xzf "$archive" -C "$app_dir"
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-deps --force-recreate app
ready=0
for attempt in $(seq 1 24); do
  health="$(docker inspect fitness-class-app-1 --format '{{.State.Health.Status}}')"
  if [[ "$health" = healthy ]] && curl -fsS -m 10 http://127.0.0.1:3100/api/health > "$backup_dir/health.json"; then
    if python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); sys.exit(0 if d.get("ok") and d.get("db") else 1)' "$backup_dir/health.json"; then
      ready=1
      break
    fi
  fi
  sleep 5
done
[[ "$ready" = 1 ]]
curl -fsS --retry 3 -m 25 https://tice.chaina1.com/login -o "$backup_dir/public-login.html"
grep -q '欢迎登录' "$backup_dir/public-login.html"
grep -q 'login-canvas' "$backup_dir/public-login.html"
for asset in images/login/track-light.webp images/login/track-dark.webp fonts/smiley-sans.woff2; do
  curl -fsS --retry 3 -m 25 "https://tice.chaina1.com/$asset" -o /dev/null
done
trap - ERR
echo "RELEASE_PASSED=$release_id"
docker inspect fitness-class-app-1 --format '{{.Config.Image}} {{.Image}} {{.State.Health.Status}}'
cat "$backup_dir/health.json"
df -h /
