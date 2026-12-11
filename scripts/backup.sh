#!/usr/bin/env bash
#
# 数据库与媒体卷备份脚本
# 用法：bash scripts/backup.sh
# 建议 crontab：0 3 * * * /opt/fitness-class/scripts/backup.sh >> /var/log/fitness-backup.log 2>&1
#
# 安全约定：
# - 默认强制加密；确需明文备份必须显式设置 ALLOW_UNENCRYPTED_BACKUP=1。
# - 自动读取 .env.production 中的备份变量；进程环境变量优先。
# - 每份备份生成 SHA-256 校验文件；恢复前必须通过完整性检查。
# - 异地复制失败会令脚本失败，避免“看似成功、实际只有本机一份”。

set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/fitness-class}"
COMPOSE_FILE="${COMPOSE_FILE:-$APP_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env.production}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
KEEP_DAYS="${KEEP_DAYS:-30}"
DB_SERVICE="${DB_SERVICE:-db}"
APP_SERVICE="${APP_SERVICE:-app}"
DB_CONTAINER="${DB_CONTAINER:-}"
APP_CONTAINER="${APP_CONTAINER:-}"
MEDIA_DIR_IN_CONTAINER="${MEDIA_DIR:-/app/media}"
STAMP="$(date +%Y%m%d-%H%M%S)"
TMP_FILES=()

log() { echo "[$(date '+%F %T')] $*" >&2; }
die() {
  log "备份失败：$*"
  if [ -n "${BACKUP_FAILURE_WEBHOOK_URL:-}" ]; then
    curl -fsS -m 15 -X POST -H 'Content-Type: application/json' \
      -d "{\"text\":\"fitness-class backup failed on $(hostname) at $(date '+%F %T')\"}" \
      "$BACKUP_FAILURE_WEBHOOK_URL" >/dev/null 2>&1 || true
  fi
  exit 1
}

cleanup() {
  local f
  for f in "${TMP_FILES[@]:-}"; do
    if [ -n "$f" ]; then rm -f -- "$f"; fi
  done
  return 0
}
trap cleanup EXIT
trap 'die "命令在第 $LINENO 行失败"' ERR

# 只读取需要的 KEY=VALUE，不 source 整个环境文件，避免密码中的 $、空格等被 shell 执行。
# 已存在的进程环境变量优先，便于 cron/systemd 覆盖。
read_env_value() {
  local key="$1" line value
  [ -f "$ENV_FILE" ] || return 0
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$ENV_FILE" | tail -n 1 || true)"
  [ -n "$line" ] || return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "$value" == \"*\" && "$value" == *\" ]]; then
    value="${value:1:${#value}-2}"
  elif [[ "$value" == \'*\' && "$value" == *\' ]]; then
    value="${value:1:${#value}-2}"
  fi
  printf '%s' "$value"
}

load_setting() {
  local key="$1" current
  current="${!key:-}"
  if [ -z "$current" ]; then
    current="$(read_env_value "$key")"
    [ -z "$current" ] || export "$key=$current"
  fi
}

for key in POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD BACKUP_ENC_PASSPHRASE \
           BACKUP_REMOTE_DEST BACKUP_REMOTE_REQUIRED ALLOW_UNENCRYPTED_BACKUP \
           BACKUP_HEALTHCHECK_URL BACKUP_FAILURE_WEBHOOK_URL; do
  load_setting "$key"
done

DB_USER="${POSTGRES_USER:-fitness}"
DB_NAME="${POSTGRES_DB:-fitness}"
ALLOW_UNENCRYPTED_BACKUP="${ALLOW_UNENCRYPTED_BACKUP:-0}"
BACKUP_REMOTE_REQUIRED="${BACKUP_REMOTE_REQUIRED:-0}"

if [ -z "${BACKUP_ENC_PASSPHRASE:-}" ] && [ "$ALLOW_UNENCRYPTED_BACKUP" != "1" ]; then
  die "未设置 BACKUP_ENC_PASSPHRASE。请在 $ENV_FILE 配置强口令；仅临时测试可用 ALLOW_UNENCRYPTED_BACKUP=1。"
fi

mkdir -p "$BACKUP_DIR"

compose_base() {
  if [ -n "$DB_CONTAINER" ]; then
    return 1
  fi
  [ -f "$COMPOSE_FILE" ] || return 1
  if [ -f "$ENV_FILE" ]; then
    docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
  else
    docker compose -f "$COMPOSE_FILE" "$@"
  fi
}

db_exec() {
  if [ -n "$DB_CONTAINER" ]; then
    docker exec -i -e PGPASSWORD "$DB_CONTAINER" "$@"
  else
    compose_base exec -T -e PGPASSWORD "$DB_SERVICE" "$@"
  fi
}

app_exec() {
  if [ -n "$APP_CONTAINER" ]; then
    docker exec -i "$APP_CONTAINER" "$@"
  else
    compose_base exec -T "$APP_SERVICE" "$@"
  fi
}

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{print $1}'
  else
    shasum -a 256 "$1" | awk '{print $1}'
  fi
}

make_checksum() {
  local file="$1" sum
  sum="$(sha256_file "$file")"
  printf '%s  %s\n' "$sum" "$(basename "$file")" > "$file.sha256"
}

encrypt_file() {
  local src="$1" encrypted
  if [ -z "${BACKUP_ENC_PASSPHRASE:-}" ]; then
    printf '%s' "$src"
    return 0
  fi
  encrypted="$src.enc"
  openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt \
    -pass env:BACKUP_ENC_PASSPHRASE -in "$src" -out "$encrypted"
  rm -f -- "$src"
  printf '%s' "$encrypted"
}

sync_remote() {
  local file="$1" checksum="$1.sha256"
  if [ -z "${BACKUP_REMOTE_DEST:-}" ]; then
    if [ "$BACKUP_REMOTE_REQUIRED" = "1" ]; then
      die "BACKUP_REMOTE_REQUIRED=1，但未配置 BACKUP_REMOTE_DEST"
    fi
    log "提醒：未配置异地备份目标，当前文件仅保存在本机"
    return 0
  fi
  if command -v rclone >/dev/null 2>&1; then
    rclone copy "$file" "$BACKUP_REMOTE_DEST"
    rclone copy "$checksum" "$BACKUP_REMOTE_DEST"
  else
    scp -q -o BatchMode=yes -o ConnectTimeout=20 "$file" "$checksum" "$BACKUP_REMOTE_DEST/"
  fi
  log "已同步至异地：$BACKUP_REMOTE_DEST"
}

verify_and_publish() {
  local raw="$1" kind="$2" final
  [ -s "$raw" ] || die "$kind 备份为空"
  gzip -t "$raw" || die "$kind gzip 完整性检查失败"
  final="$(encrypt_file "$raw")"
  [ -s "$final" ] || die "$kind 加密后文件为空"
  make_checksum "$final"
  sync_remote "$final"
  log "$kind 备份完成：$(basename "$final")（$(du -h "$final" | cut -f1)）"
  printf '%s' "$final"
}

notify_success() {
  [ -z "${BACKUP_HEALTHCHECK_URL:-}" ] && return 0
  curl -fsS -m 15 "${BACKUP_HEALTHCHECK_URL}" >/dev/null || log "警告：备份成功，但健康检查上报失败"
}

export PGPASSWORD="${POSTGRES_PASSWORD:-}"
[ -n "$PGPASSWORD" ] || log "提醒：POSTGRES_PASSWORD 为空；若数据库使用 trust 或本地测试配置可忽略"

DB_RAW="$BACKUP_DIR/fitness-$STAMP.sql.gz"
log "开始备份数据库 $DB_NAME"
db_exec pg_dump -U "$DB_USER" -d "$DB_NAME" --no-owner --no-privileges | gzip -6 > "$DB_RAW"
DB_FINAL="$(verify_and_publish "$DB_RAW" "数据库")"

# 媒体卷默认每周日备份。数据库与媒体必须配套恢复。
MEDIA_BACKUP="${MEDIA_BACKUP:-1}"
MEDIA_WEEKDAY="${MEDIA_BACKUP_WEEKDAY:-7}"
if [ "$MEDIA_BACKUP" = "1" ] && [ "$(date +%u)" = "$MEDIA_WEEKDAY" ]; then
  if app_exec test -d "$MEDIA_DIR_IN_CONTAINER" 2>/dev/null; then
    MEDIA_RAW="$BACKUP_DIR/media-$STAMP.tar.gz"
    log "开始备份媒体卷 $MEDIA_DIR_IN_CONTAINER"
    app_exec tar -czf - -C "$MEDIA_DIR_IN_CONTAINER" . > "$MEDIA_RAW"
    MEDIA_FINAL="$(verify_and_publish "$MEDIA_RAW" "媒体")"
  else
    log "跳过媒体备份：容器内没有 $MEDIA_DIR_IN_CONTAINER"
  fi
fi

# 只清理本脚本生成的备份及校验文件；不会删除其他发布归档。
DELETED="$(find "$BACKUP_DIR" -maxdepth 1 -type f \( \
  -name 'fitness-*.sql.gz' -o -name 'fitness-*.sql.gz.enc' -o \
  -name 'media-*.tar.gz' -o -name 'media-*.tar.gz.enc' -o \
  -name 'fitness-*.sha256' -o -name 'media-*.sha256' \
\) -mtime "+$KEEP_DAYS" -print -delete | wc -l)"
if [ "$DELETED" -gt 0 ]; then
  log "已清理过期备份文件 $DELETED 个"
fi

notify_success
log "全部完成。恢复命令：bash scripts/restore-backup.sh --file $(basename "$DB_FINAL") --confirm RESTORE"
