#!/usr/bin/env bash
# 逐页测开发模式响应时间：cold（首次编译）与 warm（已编译）
# 用法：bash scripts/perf-probe.sh [base_url]
set -u
BASE="${1:-http://localhost:3000}"
cd "$(dirname "$0")/.." || exit 1
N="C:/Users/19786/.workbuddy-ai/binaries/node/versions/22.22.2-6/node.exe"

T=$($N scripts/dev-token.mjs 13900000001)
ST=$($N scripts/dev-token.mjs 2023010001)
AT=$($N scripts/dev-token.mjs 13800000000)

CID=$(docker exec fitness-db psql -U fitness -d fitness -t -A -c "select id from \"ClassGroup\" where name like '计算机 2301%' limit 1" | tr -d '\r')
SID=$(docker exec fitness-db psql -U fitness -d fitness -t -A -c "select s.id from \"Student\" s where s.\"classId\"='$CID' and s.gender='F' limit 1" | tr -d '\r')

probe() {
  local name="$1" path="$2" tok="$3"
  local cold warm code bytes
  if [ -n "$tok" ]; then
    cold=$(curl -s -o /tmp/p1.html -w "%{time_starttransfer} %{http_code} %{size_download}" -m 180 -H "Cookie: fc_session=$tok" "$BASE$path")
    warm=$(curl -s -o /tmp/p2.html -w "%{time_starttransfer} %{http_code} %{size_download}" -m 180 -H "Cookie: fc_session=$tok" "$BASE$path")
  else
    cold=$(curl -s -o /tmp/p1.html -w "%{time_starttransfer} %{http_code} %{size_download}" -m 180 "$BASE$path")
    warm=$(curl -s -o /tmp/p2.html -w "%{time_starttransfer} %{http_code} %{size_download}" -m 180 "$BASE$path")
  fi
  printf "%-14s %-52s cold=%-8s warm=%-8s code=%s\n" \
    "$name" "$path" \
    "$(echo "$cold" | awk '{printf "%.0fms", $1*1000}')" \
    "$(echo "$warm" | awk '{printf "%.0fms", $1*1000}')" \
    "$(echo "$warm" | awk '{print $2}')"
}

echo "══════════════════════════════════════════════════════════════════════════"
echo " 基准地址：$BASE"
echo "══════════════════════════════════════════════════════════════════════════"
probe "登录页"        "/login"                                   ""
probe "教师首页"      "/teacher"                                 "$T"
probe "班级总览"      "/teacher/$CID"                            "$T"
probe "成绩录入"      "/teacher/$CID/entry"                      "$T"
probe "历史导入"      "/teacher/$CID/import"                     "$T"
probe "学生详情"      "/teacher/$CID/student/$SID"               "$T"
probe "设置"          "/teacher/settings"                        "$T"
probe "我的成绩"      "/me"                                      "$ST"
probe "我的建议"      "/me/advice"                               "$ST"
probe "全局总览"      "/admin"                                   "$AT"
probe "教师管理"      "/admin/teachers"                          "$AT"
probe "演示数据"      "/admin/demo"                              "$AT"
echo "══════════════════════════════════════════════════════════════════════════"
