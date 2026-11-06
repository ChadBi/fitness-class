#!/usr/bin/env bash
#
# 数据库备份脚本
# 用法：bash scripts/backup.sh
# 建议 crontab：0 3 * * * /opt/fitness-class/scripts/backup.sh >> /var/log/fitness-backup.log 2>&1
#
# 只备份本项目自己的数据库容器，不影响宿主机上其他服务。

set -euo pipefail

APP_DIR="${APP_DIR:-/opt/fitness-class}"
COMPOSE_FILE="$APP_DIR/docker-compose.prod.yml"
ENV_FILE="$APP_DIR/.env.production"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"

mkdir -p "$BACKUP_DIR"

# 从 .env.production 读取数据库账号（不打印密码）
DB_USER="$(grep -E '^POSTGRES_USER=' "$ENV_FILE" | cut -d= -f2 | tr -d '"')"
DB_NAME="$(grep -E '^POSTGRES_DB=' "$ENV_FILE" | cut -d= -f2 | tr -d '"')"
DB_USER="${DB_USER:-fitness}"
DB_NAME="${DB_NAME:-fitness}"

STAMP="$(date +%Y%m%d-%H%M%S)"
OUT="$BACKUP_DIR/fitness-$STAMP.sql.gz"

echo "[$(date '+%F %T')] 开始备份 $DB_NAME"

docker exec -e PGPASSWORD="$(grep -E '^POSTGRES_PASSWORD=' "$ENV_FILE" | cut -d= -f2 | tr -d '"')" \
  fitness-class-db-1 pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges \
  | gzip > "$OUT"

SIZE="$(du -h "$OUT" | cut -f1)"
echo "[$(date '+%F %T')] 备份完成：$OUT（$SIZE）"

# 健美操示范视频（媒体卷）。按周备份：视频不是每节课都变，天天压一份太占带宽与空间。
# MEDIA_BACKUP_WEEKDAY 默认 7（周日）。MEDIA_BACKUP=0 可关闭。
MEDIA_BACKUP="${MEDIA_BACKUP:-1}"
MEDIA_WEEKDAY="${MEDIA_BACKUP_WEEKDAY:-7}"
if [ "$MEDIA_BACKUP" = "1" ] && [ "$(date +%u)" = "$MEDIA_WEEKDAY" ]; then
  MEDIA_DIR_IN_CONTAINER="${MEDIA_DIR:-/app/media}"
  MEDIA_OUT="$BACKUP_DIR/media-$STAMP.tar.gz"
  if docker exec fitness-class-app-1 test -d "$MEDIA_DIR_IN_CONTAINER" 2>/dev/null; then
    docker exec fitness-class-app-1 tar -czf - -C "$MEDIA_DIR_IN_CONTAINER" . > "$MEDIA_OUT"
    gzip -t "$MEDIA_OUT"
    echo "[$(date '+%F %T')] 媒体备份完成：$MEDIA_OUT（$(du -h "$MEDIA_OUT" | cut -f1)）"
    # 恢复：docker exec -i fitness-class-app-1 tar -xzf - -C /app/media < media-xxx.tar.gz
    find "$BACKUP_DIR" -name 'media-*.tar.gz' -mtime "+$KEEP_DAYS" -print -delete | wc -l \
      | xargs -I{} echo "[$(date '+%F %T')] 清理过期媒体备份 {} 个"
  else
    echo "[$(date '+%F %T')] 跳过媒体备份：容器内没有 $MEDIA_DIR_IN_CONTAINER"
  fi
fi

# 清理过期备份
DELETED="$(find "$BACKUP_DIR" -name 'fitness-*.sql.gz' -mtime "+$KEEP_DAYS" -print -delete | wc -l)"
[ "$DELETED" -gt 0 ] && echo "[$(date '+%F %T')] 清理过期备份 $DELETED 个"

# 保留最近 7 份的列表
echo "--- 当前备份 ---"
ls -lh "$BACKUP_DIR" | tail -8
