#!/usr/bin/env bash
# 逐路由 × 逐角色的访问矩阵（打到线上）
# 期望：保护页对未登录返回 307（跳登录），对越权角色返回 403，正常返回 200
set -uo pipefail
cd "$(dirname "$0")/.."
source .smoke.env

BASE="https://tice.chaina1.com"
C() { curl -s -o /dev/null -w "%{http_code}" -m 60 --noproxy '*' "$@"; }

row() { printf "%-52s %-5s %-5s %-5s %-5s %-5s %-5s\n" "$1" "$2" "$3" "$4" "$5" "$6" "$7"; }

echo "路由                                                      匿名  学生  本人  他师  幽灵  管理"
echo "--------------------------------------------------------------------------------------------------"

# T=班主任本人 O=其他教师 X=不存在的教师账号
probe() {
  local path="$1"
  row "$path" \
    "$(C "$BASE$path")" \
    "$(C -H "Cookie: fc_session=$S" "$BASE$path")" \
    "$(C -H "Cookie: fc_session=$T" "$BASE$path")" \
    "$(C -H "Cookie: fc_session=$O" "$BASE$path")" \
    "$(C -H "Cookie: fc_session=$X" "$BASE$path")" \
    "$(C -H "Cookie: fc_session=$A" "$BASE$path")"
}

probe "/login"
probe "/me"
probe "/me/advice"
probe "/me?batch=$BID"
probe "/me?batch=notexist"
probe "/teacher"
probe "/teacher/settings"
probe "/teacher/$CID"
probe "/teacher/$CID/entry"
probe "/teacher/$CID/import"
probe "/teacher/$CID/manage"
probe "/teacher/$CID/print"
probe "/teacher/$CID/print?batch=$BID"
probe "/teacher/$CID/print?batch=notexist"
probe "/teacher/$CID/export"
probe "/teacher/$CID/export?batch=notexist"
probe "/teacher/$CID/student/$SID"
probe "/teacher/notaclassid"
probe "/admin"
probe "/admin/teachers"
probe "/admin/demo"
probe "/admin/audit"
probe "/403"
probe "/nonexistent-page"
