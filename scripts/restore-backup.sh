#!/usr/bin/env bash
#
# 校验并恢复 scripts/backup.sh 生成的数据库备份。
#
# 安全模式（默认）：恢复到一个全新的临时数据库，输出关键表计数，然后删除临时库。
#   bash scripts/restore-backup.sh --file backups/fitness-YYYYmmdd-HHMMSS.sql.gz.enc
#
# 正式恢复（会覆盖目标库现有数据，必须人工确认并先做当前备份）：
#   bash scripts/restore-backup.sh --file backups/fitness-...sql.gz.enc \
#     --target fitness --confirm RESTORE
#
# 媒体恢复只允许与数据库同批次执行，且必须显式提供 --media；目标目录会先清空。
#   ... --media backups/media-...tar.gz.enc --confirm RESTORE_MEDIA
#
# 依赖：docker、gzip、openssl、sha256sum/shasum；不在宿主机保存明文 dump。

set -euo pipefail
umask 077

APP_DIR="${APP_DIR:-/opt/fitness-class}"
COMPOSE_FILE="${COMPOSE_FILE:-$APP_DIR/docker-compose.prod.yml}"
ENV_FILE="${ENV_FILE:-$APP_DIR/.env.production}"
BACKUP_DIR="${BACKUP_DIR:-$APP_DIR/backups}"
DB_SERVICE="${DB_SERVICE:-db}"
APP_SERVICE="${APP_SERVICE:-app}"
DB_CONTAINER="${DB_CONTAINER:-}"
APP_CONTAINER="${APP_CONTAINER:-}"
MEDIA_DIR_IN_CONTAINER="${MEDIA_DIR:-/app/media}"
FILE=""
MEDIA_FILE=""
TARGET_DB=""
DB_CONFIRMED=0
MEDIA_CONFIRMED=0
KEEP_VERIFY_DB=0
TMP_DIR=""

log() { echo "[$(date '+%F %T')] $*" >&2; }
die() { log "恢复失败：$*"; exit 1; }
trap 'die "命令在第 $LINENO 行失败"' ERR
cleanup_tmp() {
  if [ -n "${TMP_DIR:-}" ] && [ -d "$TMP_DIR" ]; then rm -rf -- "$TMP_DIR"; fi
}
trap cleanup_tmp EXIT

usage() {
  sed -n '2,24p' "$0"
  exit "${1:-0}"
}

while [ $# -gt 0 ]; do
  case "$1" in
    --file) FILE="${2:-}"; shift 2 ;;
    --media) MEDIA_FILE="${2:-}"; shift 2 ;;
    --target) TARGET_DB="${2:-}"; shift 2 ;;
    --confirm)
      case "${2:-}" in
        RESTORE) DB_CONFIRMED=1 ;;
        RESTORE_MEDIA) MEDIA_CONFIRMED=1 ;;
        *) die "未知确认值：${2:-}" ;;
      esac
      shift 2 ;;
    --keep-verify-db) KEEP_VERIFY_DB=1; shift ;;
    -h|--help) usage 0 ;;
    *) die "未知参数：$1（使用 --help 查看用法）" ;;
  esac
done

[ -n "$FILE" ] || usage 1
[ -f "$FILE" ] || die "备份文件不存在：$FILE"
[[ "$FILE" != *..* ]] || die "备份路径不能包含 .."
[ -f "$FILE.sha256" ] || die "缺少校验文件：$FILE.sha256"

read_env_value() {
  local key="$1" line value
  [ -f "$ENV_FILE" ] || return 0
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "$ENV_FILE" | tail -n 1 || true)"
  [ -n "$line" ] || return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  if [[ "$value" == \"*\" && "$value" == *\" ]]; then value="${value:1:${#value}-2}"; fi
  if [[ "$value" == \'*\' && "$value" == *\' ]]; then value="${value:1:${#value}-2}"; fi
  printf '%s' "$value"
}

load_setting() {
  local key="$1" current="${!key:-}"
  if [ -z "$current" ]; then
    current="$(read_env_value "$key")"
    [ -z "$current" ] || export "$key=$current"
  fi
}
for key in POSTGRES_USER POSTGRES_DB POSTGRES_PASSWORD BACKUP_ENC_PASSPHRASE; do load_setting "$key"; done
DB_USER="${POSTGRES_USER:-fitness}"
SOURCE_DB="${POSTGRES_DB:-fitness}"
export PGPASSWORD="${POSTGRES_PASSWORD:-}"

sha256_file() {
  if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | awk '{print $1}'
  else shasum -a 256 "$1" | awk '{print $1}'; fi
}

EXPECTED="$(awk '{print $1}' "$FILE.sha256")"
ACTUAL="$(sha256_file "$FILE")"
[ "$EXPECTED" = "$ACTUAL" ] || die "SHA-256 不匹配，拒绝恢复"
log "备份完整性校验通过"

compose_base() {
  if [ -f "$COMPOSE_FILE" ]; then
    if [ -f "$ENV_FILE" ]; then
      docker compose -f "$COMPOSE_FILE" --env-file "$ENV_FILE" "$@"
    else
      docker compose -f "$COMPOSE_FILE" "$@"
    fi
  else
    docker compose "$@"
  fi
}

db_exec_no_input() {
  if [ -n "$DB_CONTAINER" ]; then docker exec -e PGPASSWORD "$DB_CONTAINER" "$@"
  else compose_base exec -T -e PGPASSWORD "$DB_SERVICE" "$@"; fi
}

db_exec_input() {
  if [ -n "$DB_CONTAINER" ]; then docker exec -i -e PGPASSWORD "$DB_CONTAINER" "$@"
  else compose_base exec -T -e PGPASSWORD "$DB_SERVICE" "$@"; fi
}

app_exec_input() {
  if [ -n "$APP_CONTAINER" ]; then docker exec -i "$APP_CONTAINER" "$@"
  else compose_base exec -T "$APP_SERVICE" "$@"; fi
}

TMP_DIR="$(mktemp -d)"

decrypt_to() {
  local src="$1" dest="$2"
  if [[ "$src" == *.enc ]]; then
    [ -n "${BACKUP_ENC_PASSPHRASE:-}" ] || die "加密备份需要 BACKUP_ENC_PASSPHRASE"
    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 \
      -pass env:BACKUP_ENC_PASSPHRASE -in "$src" -out "$dest"
  else
    cp -- "$src" "$dest"
  fi
}

SQL_GZ="$TMP_DIR/database.sql.gz"
decrypt_to "$FILE" "$SQL_GZ"
gzip -t "$SQL_GZ" || die "解密后的 gzip 完整性检查失败"
log "数据库备份解密与 gzip 校验通过"

CREATED_DB=""
cleanup_verify_db() {
  if [ -n "$CREATED_DB" ] && [ "$KEEP_VERIFY_DB" != "1" ]; then
    db_exec_no_input psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
      -c "DROP DATABASE IF EXISTS \"$CREATED_DB\" WITH (FORCE);" >/dev/null 2>&1 || true
  fi
}
cleanup_all() {
  cleanup_verify_db
  cleanup_tmp
}
trap cleanup_all EXIT

if [ -z "$TARGET_DB" ]; then
  TARGET_DB="fitness_verify_$(date +%Y%m%d_%H%M%S)"
  CREATED_DB="$TARGET_DB"
  log "进入安全校验模式：临时数据库 $TARGET_DB，完成后自动删除"
  db_exec_no_input psql -U "$DB_USER" -d postgres -v ON_ERROR_STOP=1 \
    -c "CREATE DATABASE \"$TARGET_DB\";" >/dev/null
else
  [ "$TARGET_DB" = "$SOURCE_DB" ] || die "正式恢复目标必须是 $SOURCE_DB；恢复到其他库请省略 --target 使用临时校验模式"
  [ "$DB_CONFIRMED" = "1" ] || die "正式恢复会覆盖 $TARGET_DB。请先执行新备份，并追加 --confirm RESTORE"
  log "警告：即将覆盖正式数据库 $TARGET_DB"
fi

# pg_dump 已带 --no-owner --no-privileges；psql 不支持这两个参数。
gzip -dc "$SQL_GZ" | db_exec_input psql -U "$DB_USER" -d "$TARGET_DB" \
  -v ON_ERROR_STOP=1 >/dev/null

log "数据库恢复完成，执行关键表计数检查"
db_exec_input psql -U "$DB_USER" -d "$TARGET_DB" -v ON_ERROR_STOP=1 -At -F '=' <<'SQL'
SELECT 'User', count(*) FROM "User"
UNION ALL SELECT 'ClassGroup', count(*) FROM "ClassGroup"
UNION ALL SELECT 'Student', count(*) FROM "Student"
UNION ALL SELECT 'ScoreRecord', count(*) FROM "ScoreRecord"
UNION ALL SELECT 'BatchResult', count(*) FROM "BatchResult"
UNION ALL SELECT 'ExamAttempt', count(*) FROM "ExamAttempt";
SQL

if [ -n "$MEDIA_FILE" ]; then
  [ -f "$MEDIA_FILE" ] || die "媒体备份不存在：$MEDIA_FILE"
  [ -f "$MEDIA_FILE.sha256" ] || die "媒体备份缺少 SHA-256 校验文件"
  [ "$(awk '{print $1}' "$MEDIA_FILE.sha256")" = "$(sha256_file "$MEDIA_FILE")" ] || die "媒体备份 SHA-256 不匹配"
  [ "$MEDIA_CONFIRMED" = "1" ] || die "媒体恢复会清空目标目录，请追加 --confirm RESTORE_MEDIA"
  MEDIA_GZ="$TMP_DIR/media.tar.gz"
  decrypt_to "$MEDIA_FILE" "$MEDIA_GZ"
  gzip -t "$MEDIA_GZ" || die "媒体 gzip 完整性检查失败"
  log "警告：清空并恢复媒体目录 $MEDIA_DIR_IN_CONTAINER"
  app_exec_input sh -c 'find "$1" -mindepth 1 -delete' sh "$MEDIA_DIR_IN_CONTAINER"
  app_exec_input tar -xzf - -C "$MEDIA_DIR_IN_CONTAINER" < "$MEDIA_GZ"
  log "媒体恢复完成"
fi

if [ -n "$CREATED_DB" ] && [ "$KEEP_VERIFY_DB" = "1" ]; then
  log "临时库已保留：$TARGET_DB（检查后请手动删除）"
  CREATED_DB=""
fi
log "恢复流程全部完成"
