#!/usr/bin/env bash
# 在服务器上执行：把 prisma/migrations 下尚未应用的迁移按序执行，并写入 _prisma_migrations。
#
# 为什么不直接用 `prisma migrate deploy`：
# 生产镜像的 runner 阶段不带 prisma CLI，migrate 服务也没把 migrations 拷进镜像，
# 而 psql 一直在数据库容器里现成可用。这个脚本只依赖 psql，最稳。
#
# 幂等：已记录的迁移跳过；重复执行安全。
set -euo pipefail

DB="fitness-class-db-1"
PSQL=(docker exec -i "$DB" psql -U fitness -d fitness -v ON_ERROR_STOP=1)
PSQL_Q=(docker exec "$DB" psql -U fitness -d fitness -t -A)

applied_count=0
skipped_count=0

for dir in prisma/migrations/*/; do
  name=$(basename "$dir")
  file="$dir/migration.sql"
  [ -f "$file" ] || continue

  exists=$("${PSQL_Q[@]}" -c "select 1 from _prisma_migrations where migration_name = '$name'" || true)
  if [ -n "$exists" ]; then
    skipped_count=$((skipped_count + 1))
    continue
  fi

  echo "→ 应用迁移 $name"
  checksum=$(sha256sum "$file" | cut -d' ' -f1)
  "${PSQL[@]}" < "$file"
  "${PSQL[@]}" -c "insert into _prisma_migrations
    (id, checksum, finished_at, migration_name, started_at, applied_steps_count)
    values (gen_random_uuid()::text, '$checksum', now(), '$name', now(), 1);" > /dev/null
  applied_count=$((applied_count + 1))
done

echo "迁移完成：新应用 $applied_count 个，跳过 $skipped_count 个已应用"
