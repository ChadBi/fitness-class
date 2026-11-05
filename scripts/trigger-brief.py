#!/usr/bin/env python3
"""
触发「生成班级简报」这个 server action，用于在线上复现 AI 失败。
用法：python3 trigger-brief.py <page.html>  → 打印 action id
"""
import re
import sys

path = sys.argv[1] if len(sys.argv) > 1 else "/tmp/page.html"
html = open(path, encoding="utf-8").read()

anchor = html.find('name="batchId"')
if anchor < 0:
    print("NONE")
    sys.exit(1)

# 找锚点之前最近的 $ACTION_ID_
matches = list(re.finditer(r"\$ACTION_ID_([a-f0-9]+)", html[:anchor]))
print(matches[-1].group(1) if matches else "NONE")
