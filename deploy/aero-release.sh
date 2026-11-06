#!/usr/bin/env bash
# 健美操 v2 发布脚本（服务器 /opt/fitness-class 下以 root 执行）
#   bash aero-release.sh aero-YYYYMMDD-HHMMSS
# 发布包 <id>.tar.gz：src/ public/（不含 pose）prisma/ package*.json tailwind.config.ts Dockerfile docker-compose.prod.yml
#
# 与 ui-* 发布相比多了三件事：
#   1. 数据库迁移（只新增可空列，旧镜像在新表结构上也能跑，所以回滚不回退数据库）；
#   2. docker-compose.prod.yml 新增媒体数据卷 fitness-class-media（示范视频）；
#   3. 卷必须由新镜像第一次挂载，才能继承 /app/media 的属主 nextjs:1001。
set -euo pipefail
release_id="${1:?release id required}"
[[ "$release_id" =~ ^aero-[0-9]{8}-[0-9]{6}$ ]] || exit 2
app_dir=/opt/fitness-class
archive="$app_dir/$release_id.tar.gz"
stage="$app_dir/.release-builds/$release_id"
backup_dir="$app_dir/backups/$release_id"
cd "$app_dir"
[[ "$(pwd -P)" = /opt/fitness-class ]] || exit 2
[[ -f "$archive" ]] || { echo "missing $archive"; exit 2; }
umask 077
mkdir -p "$stage" "$backup_dir"

# ── 1. 备份：镜像、源码、编排文件、数据库 ──
old_image="$(docker inspect fitness-class-app-1 --format '{{.Image}}')"
printf '%s\n' "$old_image" > "$backup_dir/image-id.txt"
docker image tag "$old_image" "fitness-class-app:$release_id-rollback"
tar -czf "$backup_dir/source.tar.gz" src public prisma package.json package-lock.json tailwind.config.ts Dockerfile docker-compose.prod.yml
db_user="$(sed -n 's/^POSTGRES_USER=//p' .env.production | tr -d '\r"')"
db_name="$(sed -n 's/^POSTGRES_DB=//p' .env.production | tr -d '\r"')"
docker exec fitness-class-db-1 pg_dump -U "${db_user:-fitness}" -d "${db_name:-fitness}" --no-owner --no-privileges | gzip > "$backup_dir/database.sql.gz"
gzip -t "$backup_dir/source.tar.gz" "$backup_dir/database.sql.gz"
echo "BACKUP_READY=$backup_dir"

cat > "$backup_dir/rollback.sh" <<'ROLLBACK'
#!/usr/bin/env bash
# 还原发布前的源码、编排文件与镜像。数据库保留（新增列可空，旧代码不读它们）；媒体卷保留。
set -euo pipefail
backup_dir="$(cd "$(dirname "$0")" && pwd -P)"
[[ "$backup_dir" == /opt/fitness-class/backups/aero-* ]] || exit 2
cd /opt/fitness-class
[[ "$(pwd -P)" = /opt/fitness-class ]] || exit 2
stamp="$(date +%s)-$$"
mkdir -p "$backup_dir/failed-$stamp"
mv src public prisma "$backup_dir/failed-$stamp/" 2>/dev/null || true
cp Dockerfile docker-compose.prod.yml "$backup_dir/failed-$stamp/" 2>/dev/null || true
tar -xzf "$backup_dir/source.tar.gz"
docker image tag "$(cat "$backup_dir/image-id.txt")" fitness-class-app:latest
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --no-deps --force-recreate app
ROLLBACK
chmod 700 "$backup_dir/rollback.sh"

available_kb="$(df -Pk / | awk 'NR==2 {print $4}')"
(( available_kb > 3000000 )) || { echo 'Insufficient build space'; exit 1; }

# ── 2. 干净目录构建 ──
tar -cf - .dockerignore next.config.ts next-env.d.ts postcss.config.mjs tsconfig.json data | tar -xf - -C "$stage"
tar -xzf "$archive" -C "$stage"
cat > "$stage/build.override.yml" <<OVERRIDE
services:
  app:
    build:
      context: $stage
OVERRIDE
echo "BUILD_STARTED=$release_id"
docker compose -f "$stage/docker-compose.prod.yml" -f "$stage/build.override.yml" --env-file "$app_dir/.env.production" build app > "$backup_dir/build.log" 2>&1 || { tail -70 "$backup_dir/build.log"; exit 1; }
echo "BUILD_PASSED=$release_id"

# ── 3. 切换：整体替换代码与编排文件 → 迁移 → 重建 app；任一步失败自动回滚 ──
trap 'rc=$?; echo "RELEASE_FAILED: rolling back app"; bash "$backup_dir/rollback.sh"; exit "$rc"' ERR
mkdir -p "$backup_dir/replaced"
mv src public prisma "$backup_dir/replaced/"
cp Dockerfile docker-compose.prod.yml "$backup_dir/replaced/"
tar -xzf "$archive" -C "$app_dir"
bash "$app_dir/apply-migrations.sh" | tee "$backup_dir/migrate.log"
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
# 媒体目录：存在、属主 1001、可写
docker exec fitness-class-app-1 sh -c 'test -d /app/media && test -w /app/media && stat -c "%u:%g" /app/media' | tee "$backup_dir/media-owner.txt"
grep -q '^1001:' "$backup_dir/media-owner.txt"
# 视频接口未登录应返回 401，说明路由已上线且鉴权生效
code="$(curl -s -o /dev/null -w '%{http_code}' -m 20 https://tice.chaina1.com/api/aerobics/routines/zzzzzzzzzzzzzzzzzzzzzzzz/video)"
echo "video api unauth: $code"
[[ "$code" = 401 ]]
curl -fsS --retry 3 -m 25 https://tice.chaina1.com/login -o "$backup_dir/public-login.html"
grep -q '欢迎登录' "$backup_dir/public-login.html"
trap - ERR
echo "RELEASE_PASSED=$release_id"
docker inspect fitness-class-app-1 --format '{{.Config.Image}} {{.Image}} {{.State.Health.Status}}'
cat "$backup_dir/health.json"; echo
docker volume inspect fitness-class-media --format '{{.Name}} {{.Mountpoint}}'
df -h /
